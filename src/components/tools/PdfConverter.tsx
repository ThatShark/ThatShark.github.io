"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Code2,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Loader2,
  Printer,
  Server,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

type ConverterTab = "img-html-to-pdf" | "pdf-to-img" | "office-convert";
type CreateSubMode = "images" | "html";
type PageSizeMode = "A4" | "FIT_IMAGE";
type MarginPt = 0 | 20 | 40;
type RenderScale = 1 | 1.5 | 2 | 3;
type OutputImageFormat = "png" | "jpg";
type OfficeDirection = "office-to-pdf" | "pdf-to-office";
type OfficeTargetFormat = "docx" | "pptx" | "xlsx";

interface ImageQueueItem {
  id: string;
  file: File;
  name: string;
  size: number;
  mimeType: string;
  previewUrl: string;
  width: number;
  height: number;
}

interface RenderedPageItem {
  pageNumber: number;
  width: number;
  height: number;
  size: number;
  format: OutputImageFormat;
  blob: Blob;
  previewUrl: string;
  fileName: string;
}

interface OfficeQueueItem {
  id: string;
  file: File;
  name: string;
  size: number;
  ext: string;
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

const SCALE_OPTIONS: { value: RenderScale; label: string; dpi: string }[] = [
  { value: 1, label: "1x", dpi: "72 DPI" },
  { value: 1.5, label: "1.5x", dpi: "108 DPI" },
  { value: 2, label: "2x", dpi: "144 DPI" },
  { value: 3, label: "3x", dpi: "216 DPI" },
];

const MARGIN_OPTIONS: { value: MarginPt; label: string }[] = [
  { value: 0, label: "無邊距 0pt" },
  { value: 20, label: "窄邊距 20pt" },
  { value: 40, label: "標準 40pt" },
];

const SAMPLE_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <title>Shark Hub // 技術規格報告</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", sans-serif;
      color: #111827;
      line-height: 1.65;
      margin: 0;
    }
    .header {
      border-bottom: 2px solid #111827;
      padding-bottom: 12px;
      margin-bottom: 20px;
    }
    .meta {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: #52525b;
      letter-spacing: 0.04em;
    }
    h1 {
      font-size: 22px;
      margin: 6px 0 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 16px;
      font-size: 13px;
    }
    th, td {
      border: 1px solid #d4d4d8;
      padding: 8px 10px;
      text-align: left;
    }
    th {
      background: #f4f4f5;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="meta">SHARK_HUB // MOD_02 // HTML_PRINT_EXPORT</div>
    <h1>本地端文件輸出範例</h1>
  </div>
  <p>此文件透過瀏覽器原生列印管線產生，所有內容皆在本地端處理，無需上傳至遠端伺服器。</p>
  <table>
    <thead>
      <tr>
        <th>MODULE</th>
        <th>ENGINE</th>
        <th>STATUS</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>IMG_TO_PDF</td>
        <td>pdf-lib</td>
        <td>READY</td>
      </tr>
      <tr>
        <td>PDF_TO_IMG</td>
        <td>pdfjs-dist + JSZip</td>
        <td>READY</td>
      </tr>
      <tr>
        <td>OFFICE_CONVERT</td>
        <td>LibreOffice / Gotenberg API</td>
        <td>STANDBY</td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtension(name: string): string {
  const parts = name.split(".");
  if (parts.length < 2) return "";
  return parts[parts.length - 1].toLowerCase();
}

function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(0, idx) : name;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function readImageDimensions(
  url: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      resolve({ width: 0, height: 0 });
    };
    img.src = url;
  });
}

async function convertImageToPngBytes(file: File): Promise<ArrayBuffer> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`無法載入圖片：${file.name}`));
      el.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 1;
    canvas.height = img.naturalHeight || 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("瀏覽器無法初始化 Canvas 2D Context");
    }
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`轉換 PNG 失敗：${file.name}`));
      }, "image/png");
    });

    return await pngBlob.arrayBuffer();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function buildPrintableHtmlDocument(rawHtml: string): string {
  const printStyle = `<style>
@page { margin: 16mm; }
@media print {
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
</style>`;

  const trimmed = rawHtml.trim();
  if (/<html[\s>]/i.test(trimmed)) {
    if (/<head[\s>]/i.test(trimmed)) {
      return trimmed.replace(/<head([^>]*)>/i, `<head$1>${printStyle}`);
    }
    return trimmed.replace(/<html([^>]*)>/i, `<html$1><head>${printStyle}</head>`);
  }

  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <title>Shark Hub Print Export</title>
  ${printStyle}
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", sans-serif;
      color: #111827;
      line-height: 1.6;
      margin: 0;
    }
  </style>
</head>
<body>
${trimmed}
</body>
</html>`;
}

function isSupportedImageFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  return (
    file.type === "image/jpeg" ||
    file.type === "image/png" ||
    file.type === "image/webp" ||
    ext === "jpg" ||
    ext === "jpeg" ||
    ext === "png" ||
    ext === "webp"
  );
}

export function PdfConverter() {
  const [activeTab, setActiveTab] = useState<ConverterTab>("img-html-to-pdf");

  // -------------------------------------------------------------------------
  // Tab 1: Image / HTML -> PDF
  // -------------------------------------------------------------------------
  const [createSubMode, setCreateSubMode] = useState<CreateSubMode>("images");
  const [imageQueue, setImageQueue] = useState<ImageQueueItem[]>([]);
  const [pageSize, setPageSize] = useState<PageSizeMode>("A4");
  const [marginPt, setMarginPt] = useState<MarginPt>(20);
  const [isImgDragActive, setIsImgDragActive] = useState(false);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);
  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [imgStatus, setImgStatus] = useState<{
    type: "info" | "success" | "error";
    text: string;
  } | null>(null);

  const [htmlCode, setHtmlCode] = useState<string>(SAMPLE_HTML_TEMPLATE);
  const [htmlStatus, setHtmlStatus] = useState<string | null>(null);

  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const imageQueueRef = useRef<ImageQueueItem[]>([]);
  imageQueueRef.current = imageQueue;

  // -------------------------------------------------------------------------
  // Tab 2: PDF -> Image
  // -------------------------------------------------------------------------
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [isPdfDragActive, setIsPdfDragActive] = useState(false);
  const [renderScale, setRenderScale] = useState<RenderScale>(2);
  const [outputFormat, setOutputFormat] = useState<OutputImageFormat>("png");
  const [jpgQuality, setJpgQuality] = useState<number>(0.92);
  const [isRenderingPdf, setIsRenderingPdf] = useState(false);
  const [renderProgress, setRenderProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [renderedPages, setRenderedPages] = useState<RenderedPageItem[]>([]);
  const [isZipping, setIsZipping] = useState(false);
  const [pdfToImgError, setPdfToImgError] = useState<string | null>(null);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const renderedPagesRef = useRef<RenderedPageItem[]>([]);
  renderedPagesRef.current = renderedPages;

  // -------------------------------------------------------------------------
  // Tab 3: Office <-> PDF
  // -------------------------------------------------------------------------
  const officeApiUrl = (process.env.NEXT_PUBLIC_OFFICE_API_URL ?? "").trim();
  const isOfficeApiConfigured = officeApiUrl.length > 0;

  const [officeDirection, setOfficeDirection] =
    useState<OfficeDirection>("office-to-pdf");
  const [officeTargetFormat, setOfficeTargetFormat] =
    useState<OfficeTargetFormat>("docx");
  const [officeQueue, setOfficeQueue] = useState<OfficeQueueItem[]>([]);
  const [isOfficeDragActive, setIsOfficeDragActive] = useState(false);
  const [isOfficeConverting, setIsOfficeConverting] = useState(false);
  const [officeStatus, setOfficeStatus] = useState<{
    type: "info" | "success" | "error";
    text: string;
  } | null>(null);

  const officeInputRef = useRef<HTMLInputElement | null>(null);

  // Clean up all Object URLs on unmount
  useEffect(() => {
    return () => {
      for (const item of imageQueueRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
      for (const page of renderedPagesRef.current) {
        URL.revokeObjectURL(page.previewUrl);
      }
    };
  }, []);

  // -------------------------------------------------------------------------
  // Tab 1 Handlers: Images -> PDF
  // -------------------------------------------------------------------------
  const appendImageFiles = useCallback(async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    const validFiles = incoming.filter(isSupportedImageFile);
    const skippedCount = incoming.length - validFiles.length;

    if (validFiles.length === 0) {
      setImgStatus({
        type: "error",
        text: "僅支援 JPG / PNG / WEBP 圖片格式。",
      });
      return;
    }

    const created: ImageQueueItem[] = await Promise.all(
      validFiles.map(async (file, index) => {
        const previewUrl = URL.createObjectURL(file);
        const dims = await readImageDimensions(previewUrl);
        return {
          id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          name: file.name,
          size: file.size,
          mimeType: file.type || `image/${getFileExtension(file.name)}`,
          previewUrl,
          width: dims.width,
          height: dims.height,
        };
      })
    );

    setImageQueue((prev) => [...prev, ...created]);
    if (skippedCount > 0) {
      setImgStatus({
        type: "info",
        text: `已加入 ${created.length} 張圖片，略過 ${skippedCount} 個不支援的檔案。`,
      });
    } else {
      setImgStatus(null);
    }
  }, []);

  const handleImageInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void appendImageFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleImageDropZoneDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsImgDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void appendImageFiles(e.dataTransfer.files);
    }
  };

  const handleMoveImage = (index: number, delta: -1 | 1) => {
    setImageQueue((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleRemoveImage = (id: string) => {
    setImageQueue((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleClearImages = () => {
    for (const item of imageQueue) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setImageQueue([]);
    setImgStatus(null);
  };

  const handleReorderDrop = (targetId: string) => {
    if (!draggedItemId || draggedItemId === targetId) {
      setDraggedItemId(null);
      setDragOverItemId(null);
      return;
    }
    setImageQueue((prev) => {
      const fromIdx = prev.findIndex((i) => i.id === draggedItemId);
      const toIdx = prev.findIndex((i) => i.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setDraggedItemId(null);
    setDragOverItemId(null);
  };

  const handleGeneratePdfFromImages = async () => {
    if (imageQueue.length === 0 || isBuildingPdf) return;
    setIsBuildingPdf(true);
    setImgStatus({ type: "info", text: "正在建立 PDF 文件..." });

    try {
      const pdfDoc = await PDFDocument.create();

      for (const item of imageQueue) {
        const ext = getFileExtension(item.name);
        const isJpg =
          item.file.type === "image/jpeg" || ext === "jpg" || ext === "jpeg";
        const isPng = item.file.type === "image/png" || ext === "png";

        let embeddedImage;
        if (isJpg) {
          try {
            const bytes = await item.file.arrayBuffer();
            embeddedImage = await pdfDoc.embedJpg(bytes);
          } catch {
            const pngBytes = await convertImageToPngBytes(item.file);
            embeddedImage = await pdfDoc.embedPng(pngBytes);
          }
        } else if (isPng) {
          try {
            const bytes = await item.file.arrayBuffer();
            embeddedImage = await pdfDoc.embedPng(bytes);
          } catch {
            const pngBytes = await convertImageToPngBytes(item.file);
            embeddedImage = await pdfDoc.embedPng(pngBytes);
          }
        } else {
          // WEBP or other raster image -> offscreen canvas PNG export
          const pngBytes = await convertImageToPngBytes(item.file);
          embeddedImage = await pdfDoc.embedPng(pngBytes);
        }

        if (pageSize === "A4") {
          const page = pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
          const availW = A4_WIDTH_PT - marginPt * 2;
          const availH = A4_HEIGHT_PT - marginPt * 2;
          const scale = Math.min(
            availW / embeddedImage.width,
            availH / embeddedImage.height
          );
          const drawW = embeddedImage.width * scale;
          const drawH = embeddedImage.height * scale;
          const x = (A4_WIDTH_PT - drawW) / 2;
          const y = (A4_HEIGHT_PT - drawH) / 2;

          page.drawImage(embeddedImage, {
            x,
            y,
            width: drawW,
            height: drawH,
          });
        } else {
          const pageW = embeddedImage.width + marginPt * 2;
          const pageH = embeddedImage.height + marginPt * 2;
          const page = pdfDoc.addPage([pageW, pageH]);
          page.drawImage(embeddedImage, {
            x: marginPt,
            y: marginPt,
            width: embeddedImage.width,
            height: embeddedImage.height,
          });
        }
      }

      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([new Uint8Array(pdfBytes)], {
        type: "application/pdf",
      });
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const fileName = `shark-images-${stamp}.pdf`;
      triggerBlobDownload(blob, fileName);

      setImgStatus({
        type: "success",
        text: `已輸出 ${fileName}（共 ${imageQueue.length} 頁，${formatBytes(blob.size)}）。`,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "PDF 建立失敗，請確認圖片檔案完整。";
      setImgStatus({ type: "error", text: message });
    } finally {
      setIsBuildingPdf(false);
    }
  };

  // -------------------------------------------------------------------------
  // Tab 1 Handlers: HTML -> PDF (Hidden Iframe Print)
  // -------------------------------------------------------------------------
  const handlePrintHtmlToPdf = () => {
    if (!htmlCode.trim()) {
      setHtmlStatus("請先輸入 HTML 內容再進行列印輸出。");
      return;
    }

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");

    document.body.appendChild(iframe);

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      cleanup();
      setHtmlStatus("無法建立列印框架，請確認瀏覽器未封鎖 iframe。");
      return;
    }

    const printableDoc = buildPrintableHtmlDocument(htmlCode);
    doc.open();
    doc.write(printableDoc);
    doc.close();

    setHtmlStatus("已呼叫瀏覽器列印對話框，請於目的地選擇「另存為 PDF」。");

    const win = iframe.contentWindow;
    win.onafterprint = () => {
      cleanup();
    };

    window.setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        setHtmlStatus("列印觸發失敗，請檢查瀏覽器列印權限。");
      } finally {
        window.setTimeout(cleanup, 3000);
      }
    }, 220);
  };

  // -------------------------------------------------------------------------
  // Tab 2 Handlers: PDF -> Images (pdfjs-dist + JSZip)
  // -------------------------------------------------------------------------
  const clearRenderedPages = useCallback(() => {
    setRenderedPages((prev) => {
      for (const page of prev) {
        URL.revokeObjectURL(page.previewUrl);
      }
      return [];
    });
  }, []);

  const selectPdfFile = (file: File | null) => {
    if (!file) return;
    const isPdf =
      file.type === "application/pdf" || getFileExtension(file.name) === "pdf";
    if (!isPdf) {
      setPdfToImgError("請選擇有效的 .pdf 檔案。");
      return;
    }
    clearRenderedPages();
    setPdfFile(file);
    setPdfToImgError(null);
    setRenderProgress(null);
  };

  const handlePdfInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    selectPdfFile(file);
    e.target.value = "";
  };

  const handlePdfDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsPdfDragActive(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    selectPdfFile(file);
  };

  const handleResetPdfToImg = () => {
    clearRenderedPages();
    setPdfFile(null);
    setPdfToImgError(null);
    setRenderProgress(null);
  };

  const handleRenderPdfPages = async () => {
    if (!pdfFile || isRenderingPdf) return;

    clearRenderedPages();
    setPdfToImgError(null);
    setIsRenderingPdf(true);

    try {
      const pdfjsLib = await import("pdfjs-dist");
      pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

      const arrayBuffer = await pdfFile.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer),
      });
      const pdfDoc = await loadingTask.promise;
      const totalPages = pdfDoc.numPages;

      setRenderProgress({ current: 0, total: totalPages });

      const mimeType = outputFormat === "png" ? "image/png" : "image/jpeg";
      const ext = outputFormat === "png" ? "png" : "jpg";
      const results: RenderedPageItem[] = [];

      for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
        setRenderProgress({ current: pageNum, total: totalPages });

        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: renderScale });

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("無法初始化 Canvas 2D 渲染環境。");
        }

        if (outputFormat === "jpg") {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        await page.render({ canvas, canvasContext: ctx, viewport }).promise;

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error(`第 ${pageNum} 頁轉檔失敗`));
            },
            mimeType,
            outputFormat === "jpg" ? jpgQuality : undefined
          );
        });

        const previewUrl = URL.createObjectURL(blob);
        const padded = String(pageNum).padStart(3, "0");
        const renderedItem: RenderedPageItem = {
          pageNumber: pageNum,
          width: canvas.width,
          height: canvas.height,
          size: blob.size,
          format: outputFormat,
          blob,
          previewUrl,
          fileName: `page-${padded}.${ext}`,
        };

        results.push(renderedItem);
        setRenderedPages([...results]);
        page.cleanup();
      }

      await loadingTask.destroy();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "PDF 解析或渲染失敗，請確認檔案未受損或加密。";
      setPdfToImgError(message);
    } finally {
      setIsRenderingPdf(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (renderedPages.length === 0 || isZipping) return;
    setIsZipping(true);
    try {
      const zip = new JSZip();
      for (const page of renderedPages) {
        zip.file(page.fileName, page.blob);
      }
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const baseName = pdfFile ? stripExtension(pdfFile.name) : "pdf-pages";
      triggerBlobDownload(zipBlob, `${baseName}-images.zip`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "ZIP 打包過程發生錯誤。";
      setPdfToImgError(message);
    } finally {
      setIsZipping(false);
    }
  };

  // -------------------------------------------------------------------------
  // Tab 3 Handlers: Office <-> PDF
  // -------------------------------------------------------------------------
  const acceptedOfficeExtensions = useMemo(
    () =>
      officeDirection === "office-to-pdf"
        ? ["docx", "pptx", "xlsx"]
        : ["pdf"],
    [officeDirection]
  );

  const appendOfficeFiles = useCallback(
    (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      const valid: OfficeQueueItem[] = [];
      let rejected = 0;

      incoming.forEach((file, idx) => {
        const ext = getFileExtension(file.name);
        if (acceptedOfficeExtensions.includes(ext)) {
          valid.push({
            id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            file,
            name: file.name,
            size: file.size,
            ext,
          });
        } else {
          rejected += 1;
        }
      });

      if (valid.length === 0) {
        setOfficeStatus({
          type: "error",
          text: `目前方向僅接受 ${acceptedOfficeExtensions.map((e) => `.${e}`).join(" / ")} 檔案。`,
        });
        return;
      }

      setOfficeQueue((prev) => [...prev, ...valid]);
      setOfficeStatus(
        rejected > 0
          ? {
              type: "info",
              text: `已加入 ${valid.length} 個檔案，略過 ${rejected} 個不符格式的檔案。`,
            }
          : null
      );
    },
    [acceptedOfficeExtensions]
  );

  const handleOfficeInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      appendOfficeFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleOfficeDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsOfficeDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      appendOfficeFiles(e.dataTransfer.files);
    }
  };

  const handleDirectionChange = (dir: OfficeDirection) => {
    if (dir === officeDirection) return;
    setOfficeDirection(dir);
    setOfficeQueue([]);
    setOfficeStatus(null);
  };

  const handleExecuteOfficeConvert = async () => {
    if (!isOfficeApiConfigured || officeQueue.length === 0 || isOfficeConverting) {
      return;
    }

    setIsOfficeConverting(true);
    setOfficeStatus({
      type: "info",
      text: `正在透過後端服務轉換 ${officeQueue.length} 個檔案...`,
    });

    const endpoint = `${officeApiUrl.replace(/\/+$/, "")}/convert`;
    const targetFormat =
      officeDirection === "office-to-pdf" ? "pdf" : officeTargetFormat;

    try {
      let successCount = 0;

      for (const item of officeQueue) {
        const formData = new FormData();
        formData.append("file", item.file);
        formData.append("targetFormat", targetFormat);

        const response = await fetch(endpoint, {
          method: "POST",
          body: formData,
        });

        if (!response.ok) {
          const detail = await response.text().catch(() => "");
          throw new Error(
            `轉換失敗 (${response.status} ${response.statusText})：${item.name}${detail ? ` — ${detail.slice(0, 120)}` : ""}`
          );
        }

        const blob = await response.blob();
        const outName = `${stripExtension(item.name)}.${targetFormat}`;
        triggerBlobDownload(blob, outName);
        successCount += 1;
      }

      setOfficeStatus({
        type: "success",
        text: `已完成 ${successCount} 個檔案轉換並觸發下載。`,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "連線至 Office 轉換後端失敗，請檢查 API URL 與 CORS 設定。";
      setOfficeStatus({ type: "error", text: message });
    } finally {
      setIsOfficeConverting(false);
    }
  };

  // -------------------------------------------------------------------------
  // Header 3-Mode Tab Switcher
  // -------------------------------------------------------------------------
  const tabSwitcher = (
    <div
      role="tablist"
      aria-label="PDF 轉換中心模式"
      className="inline-flex flex-wrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "img-html-to-pdf"}
        onClick={() => setActiveTab("img-html-to-pdf")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "img-html-to-pdf"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <FileImage className="h-3.5 w-3.5" />
        <span>圖片 / HTML 轉 PDF</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "pdf-to-img"}
        onClick={() => setActiveTab("pdf-to-img")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "pdf-to-img"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Layers className="h-3.5 w-3.5" />
        <span>PDF 轉圖片</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "office-convert"}
        onClick={() => setActiveTab("office-convert")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "office-convert"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <FileSpreadsheet className="h-3.5 w-3.5" />
        <span>Office 互轉</span>
      </button>
    </div>
  );

  const totalImageBytes = useMemo(
    () => imageQueue.reduce((sum, item) => sum + item.size, 0),
    [imageQueue]
  );

  const totalRenderedBytes = useMemo(
    () => renderedPages.reduce((sum, item) => sum + item.size, 0),
    [renderedPages]
  );

  return (
    <ToolShell
      code="MOD_02"
      category="PDF_TOOLS"
      title="PDF 轉換中心"
      description="圖片與 HTML 轉存 PDF、PDF 轉高解析度圖片批次打包，以及預留 Office 互轉後端接口。"
      status="READY"
      headerRight={tabSwitcher}
    >
      {/* =================================================================== */}
      {/* TAB 1: 圖片 / HTML 轉 PDF                                            */}
      {/* =================================================================== */}
      {activeTab === "img-html-to-pdf" && (
        <div className="space-y-4">
          {/* Sub-mode Bar */}
          <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
              <span>// SOURCE_MODE</span>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                {createSubMode === "images" ? "IMG_TO_PDF" : "HTML_TO_PDF"}
              </span>
            </div>

            <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-xs">
              <button
                type="button"
                onClick={() => setCreateSubMode("images")}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 transition-colors cursor-pointer ${
                  createSubMode === "images"
                    ? "bg-[#22C55E] font-semibold text-[#052E16]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>圖片轉 PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateSubMode("html")}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 transition-colors cursor-pointer ${
                  createSubMode === "html"
                    ? "bg-[#22C55E] font-semibold text-[#052E16]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>HTML 轉 PDF</span>
              </button>
            </div>
          </div>

          {createSubMode === "images" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left 8 Cols: Dropzone + Sortable Queue */}
              <div className="space-y-4 lg:col-span-8">
                {/* Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsImgDragActive(true);
                  }}
                  onDragLeave={() => setIsImgDragActive(false)}
                  onDrop={handleImageDropZoneDrop}
                  onClick={() => imgInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      imgInputRef.current?.click();
                    }
                  }}
                  className={`wb-card flex flex-col items-center justify-center rounded-lg border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
                    isImgDragActive
                      ? "border-[#22C55E] bg-[var(--bg-elevated)]"
                      : "hover:border-[var(--border-hover)]"
                  }`}
                >
                  <input
                    ref={imgInputRef}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    onChange={handleImageInputChange}
                    className="hidden"
                  />
                  <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                    <Upload className="h-4 w-4 text-[#22C55E]" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
                    拖曳多張圖片至此，或點擊選取檔案
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                    ACCEPT: JPG / PNG / WEBP // 支援拖曳排序與批次合併
                  </p>
                </div>

                {/* Image Queue List */}
                <div className="wb-card overflow-hidden rounded-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5">
                    <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                      <span>// IMAGE_QUEUE</span>
                      <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[var(--text-primary)]">
                        {imageQueue.length} FILES
                      </span>
                      {imageQueue.length > 0 && (
                        <span>{formatBytes(totalImageBytes)}</span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleClearImages}
                      disabled={imageQueue.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>清空全部</span>
                    </button>
                  </div>

                  {imageQueue.length === 0 ? (
                    <div className="px-4 py-12 text-center font-mono text-xs text-[var(--text-muted)]">
                      [QUEUE_EMPTY // 尚未加入圖片，請從上方拖曳或選擇檔案]
                    </div>
                  ) : (
                    <ul className="divide-y divide-[var(--border-subtle)]">
                      {imageQueue.map((item, idx) => (
                        <li
                          key={item.id}
                          draggable
                          onDragStart={() => setDraggedItemId(item.id)}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverItemId !== item.id) {
                              setDragOverItemId(item.id);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverItemId === item.id) {
                              setDragOverItemId(null);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleReorderDrop(item.id);
                          }}
                          onDragEnd={() => {
                            setDraggedItemId(null);
                            setDragOverItemId(null);
                          }}
                          className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
                            dragOverItemId === item.id
                              ? "bg-[var(--bg-elevated)] outline-1 outline-[#22C55E]"
                              : "bg-[var(--bg-input)]/40 hover:bg-[var(--bg-elevated)]/40"
                          } ${draggedItemId === item.id ? "opacity-50" : ""}`}
                        >
                          <span
                            title="拖曳排序"
                            className="shrink-0 text-[var(--text-muted)] cursor-grab active:cursor-grabbing"
                          >
                            <GripVertical className="h-4 w-4" />
                          </span>

                          <span className="w-6 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                            {String(idx + 1).padStart(2, "0")}
                          </span>

                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.previewUrl}
                              alt={item.name}
                              className="h-full w-full object-cover"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                              {item.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                              <span>
                                {item.width > 0 && item.height > 0
                                  ? `${item.width} x ${item.height} px`
                                  : "DIM_UNKNOWN"}
                              </span>
                              <span>/</span>
                              <span>{formatBytes(item.size)}</span>
                              <span>/</span>
                              <span className="uppercase">
                                {getFileExtension(item.name) || "IMG"}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label="上移"
                              disabled={idx === 0}
                              onClick={() => handleMoveImage(idx, -1)}
                              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="下移"
                              disabled={idx === imageQueue.length - 1}
                              onClick={() => handleMoveImage(idx, 1)}
                              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="移除圖片"
                              onClick={() => handleRemoveImage(item.id)}
                              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-red-500/60 hover:text-red-400 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Right 4 Cols: PDF Layout Options & Build Action */}
              <div className="space-y-4 lg:col-span-4">
                <div className="wb-card rounded-lg p-4 space-y-5">
                  <div className="font-mono text-[11px] text-[var(--text-muted)]">
                    // EXPORT_CONFIG
                  </div>

                  {/* Page Size */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      頁面尺寸 (PAGE_SIZE)
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      <button
                        type="button"
                        onClick={() => setPageSize("A4")}
                        className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          pageSize === "A4"
                            ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                        }`}
                      >
                        <span className="font-medium">A4 標準縱向</span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          595 x 842 pt
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPageSize("FIT_IMAGE")}
                        className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          pageSize === "FIT_IMAGE"
                            ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                        }`}
                      >
                        <span className="font-medium">符合圖片尺寸</span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          FIT_IMAGE
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Margin */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      頁面邊距 (MARGIN)
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {MARGIN_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setMarginPt(opt.value)}
                          className={`rounded-md border px-2 py-2 font-mono text-[11px] transition-colors cursor-pointer ${
                            marginPt === opt.value
                              ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Specs */}
                  <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-4 font-mono text-[11px] text-[var(--text-muted)]">
                    <div className="flex justify-between">
                      <span>ENGINE</span>
                      <span className="text-[var(--text-secondary)]">pdf-lib</span>
                    </div>
                    <div className="flex justify-between">
                      <span>WEBP_PIPELINE</span>
                      <span className="text-[var(--text-secondary)]">
                        CANVAS -&gt; PNG
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>TOTAL_PAGES</span>
                      <span className="text-[var(--text-primary)]">
                        {imageQueue.length}
                      </span>
                    </div>
                  </div>

                  {/* Primary Action */}
                  <button
                    type="button"
                    disabled={imageQueue.length === 0 || isBuildingPdf}
                    onClick={handleGeneratePdfFromImages}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#22C55E] px-4 py-2.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:opacity-40 cursor-pointer"
                  >
                    {isBuildingPdf ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>正在合併輸出 PDF...</span>
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4" />
                        <span>轉換並下載 PDF</span>
                      </>
                    )}
                  </button>

                  {imgStatus && (
                    <div
                      className={`rounded-md border px-3 py-2 font-mono text-[11px] ${
                        imgStatus.type === "error"
                          ? "border-red-500/40 bg-red-500/10 text-red-400"
                          : imgStatus.type === "success"
                            ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {imgStatus.text}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Sub-mode 1B: HTML -> PDF */
            <div className="wb-card overflow-hidden rounded-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5">
                <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                  <span>// HTML_SOURCE_EDITOR</span>
                  <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                    @page margin: 16mm
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHtmlCode(SAMPLE_HTML_TEMPLATE);
                      setHtmlStatus(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>範例模板</span>
                  </button>
                  <button
                    type="button"
                    disabled={!htmlCode}
                    onClick={() => {
                      setHtmlCode("");
                      setHtmlStatus(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清空</span>
                  </button>
                  <button
                    type="button"
                    disabled={!htmlCode.trim()}
                    onClick={handlePrintHtmlToPdf}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#22C55E] px-3 py-1 font-mono text-[11px] font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:opacity-40 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>列印 / 另存 PDF</span>
                  </button>
                </div>
              </div>

              <textarea
                value={htmlCode}
                onChange={(e) => setHtmlCode(e.target.value)}
                rows={16}
                spellCheck={false}
                placeholder="在此貼上完整 HTML 文件或片段，點擊右上角「列印 / 另存 PDF」即可透過隱藏 iframe 輸出..."
                className="block w-full resize-y bg-[var(--bg-input)] p-4 font-mono text-xs leading-6 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/30 px-4 py-2 font-mono text-[11px] text-[var(--text-muted)]">
                <span>
                  {htmlStatus ??
                    "PIPELINE: HIDDEN_IFRAME -> WINDOW_PRINT (LOCAL_BROWSER)"}
                </span>
                <span>
                  {htmlCode === "" ? 0 : htmlCode.split(/\r\n|\r|\n/).length}{" "}
                  LINES / {htmlCode.length} CHARS
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: PDF 轉圖片                                                    */}
      {/* =================================================================== */}
      {activeTab === "pdf-to-img" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left 7 Cols: Single PDF Dropzone */}
            <div className="lg:col-span-7">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsPdfDragActive(true);
                }}
                onDragLeave={() => setIsPdfDragActive(false)}
                onDrop={handlePdfDrop}
                onClick={() => pdfInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    pdfInputRef.current?.click();
                  }
                }}
                className={`wb-card flex h-full min-h-[200px] flex-col items-center justify-center rounded-lg border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
                  isPdfDragActive
                    ? "border-[#22C55E] bg-[var(--bg-elevated)]"
                    : "hover:border-[var(--border-hover)]"
                }`}
              >
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handlePdfInputChange}
                  className="hidden"
                />

                {pdfFile ? (
                  <div className="flex flex-col items-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-md border border-[#22C55E]/50 bg-[var(--bg-elevated)]">
                      <FileText className="h-5 w-5 text-[#22C55E]" />
                    </div>
                    <p className="mt-3 max-w-md truncate text-sm font-semibold text-[var(--text-primary)]">
                      {pdfFile.name}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                      {formatBytes(pdfFile.size)} // 點擊或拖曳以更換 PDF 檔案
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                      <Upload className="h-4 w-4 text-[#22C55E]" />
                    </div>
                    <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
                      拖曳單一 PDF 檔案至此，或點擊選取
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                      ENGINE: PDFJS_DIST_V6 // LOCAL_CANVAS_RENDERER
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Right 5 Cols: DPI & Format Controls */}
            <div className="lg:col-span-5">
              <div className="wb-card rounded-lg p-4 space-y-4">
                <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]">
                  <span>// RENDER_PARAMETERS</span>
                  <span>
                    {renderScale}x / {outputFormat.toUpperCase()}
                  </span>
                </div>

                {/* Scale / DPI */}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    輸出解析度 (DPI_SCALE)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {SCALE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setRenderScale(opt.value)}
                        className={`flex flex-col items-center rounded-md border px-2 py-2 font-mono transition-colors cursor-pointer ${
                          renderScale === opt.value
                            ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                        }`}
                      >
                        <span className="text-xs font-semibold">{opt.label}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {opt.dpi}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Output Format */}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    圖片格式 (FORMAT)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["png", "jpg"] as OutputImageFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setOutputFormat(fmt)}
                        className={`rounded-md border px-3 py-2 font-mono text-xs uppercase transition-colors cursor-pointer ${
                          outputFormat === fmt
                            ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* JPG Quality Slider */}
                {outputFormat === "jpg" && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-primary)]">
                        JPG 壓縮品質
                      </span>
                      <span className="font-mono text-[11px] text-[#22C55E]">
                        {Math.round(jpgQuality * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1}
                      step={0.02}
                      value={jpgQuality}
                      onChange={(e) => setJpgQuality(Number(e.target.value))}
                      className="w-full accent-[#22C55E] cursor-pointer"
                    />
                  </div>
                )}

                {/* Action Row */}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!pdfFile || isRenderingPdf}
                    onClick={handleRenderPdfPages}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-[#22C55E] px-4 py-2.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:opacity-40 cursor-pointer"
                  >
                    {isRenderingPdf ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>渲染中...</span>
                      </>
                    ) : (
                      <>
                        <Layers className="h-4 w-4" />
                        <span>開始轉為圖片</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!pdfFile && renderedPages.length === 0}
                    onClick={handleResetPdfToImg}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>清空</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          {isRenderingPdf && renderProgress && (
            <div className="wb-card rounded-lg p-4">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="text-[#22C55E]">
                  RENDERING PAGE {renderProgress.current} / {renderProgress.total}
                </span>
                <span className="text-[var(--text-muted)]">
                  {renderProgress.total > 0
                    ? `${Math.round((renderProgress.current / renderProgress.total) * 100)}%`
                    : "0%"}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
                <div
                  className="h-full bg-[#22C55E] transition-all duration-150"
                  style={{
                    width: `${
                      renderProgress.total > 0
                        ? (renderProgress.current / renderProgress.total) * 100
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Error Banner */}
          {pdfToImgError && (
            <div className="wb-card flex items-center gap-2.5 rounded-lg border-red-500/40 bg-red-500/10 px-4 py-3 font-mono text-xs text-red-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{pdfToImgError}</span>
            </div>
          )}

          {/* Rendered Pages Result Grid */}
          {renderedPages.length > 0 && (
            <div className="wb-card overflow-hidden rounded-lg">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                  <span className="text-[var(--text-muted)]">
                    // RENDERED_OUTPUT
                  </span>
                  <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 text-[var(--text-primary)]">
                    {renderedPages.length} PAGES
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    TOTAL: {formatBytes(totalRenderedBytes)}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isZipping || isRenderingPdf}
                  onClick={handleDownloadAllZip}
                  className="inline-flex items-center gap-2 rounded-md bg-[#22C55E] px-3.5 py-1.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:opacity-40 cursor-pointer"
                >
                  {isZipping ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>正在打包 ZIP...</span>
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5" />
                      <span>打包下載全部 (ZIP)</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {renderedPages.map((page) => (
                  <div
                    key={page.pageNumber}
                    className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)]"
                  >
                    <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={page.previewUrl}
                        alt={page.fileName}
                        className="max-h-full max-w-full object-contain"
                      />
                      <span className="absolute left-2 top-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)]/90 px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)]">
                        PAGE_{String(page.pageNumber).padStart(3, "0")}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs font-medium text-[var(--text-primary)]">
                          {page.fileName}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                          {page.width} x {page.height} px / {formatBytes(page.size)}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => triggerBlobDownload(page.blob, page.fileName)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[#22C55E] hover:text-[#22C55E] cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        <span>下載</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: Office 互轉 (Word / PPT / Excel)                              */}
      {/* =================================================================== */}
      {activeTab === "office-convert" && (
        <div className="space-y-4">
          {/* Direction Selector Bar */}
          <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
            <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-muted)]">
              <ArrowLeftRight className="h-3.5 w-3.5 text-[#22C55E]" />
              <span>// CONVERSION_DIRECTION</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-xs">
                <button
                  type="button"
                  onClick={() => handleDirectionChange("office-to-pdf")}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 transition-colors cursor-pointer ${
                    officeDirection === "office-to-pdf"
                      ? "bg-[#22C55E] font-semibold text-[#052E16]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>.docx / .pptx / .xlsx</span>
                  <ArrowRight className="h-3 w-3" />
                  <span>.pdf</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDirectionChange("pdf-to-office")}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 transition-colors cursor-pointer ${
                    officeDirection === "pdf-to-office"
                      ? "bg-[#22C55E] font-semibold text-[#052E16]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>.pdf</span>
                  <ArrowRight className="h-3 w-3" />
                  <span>.docx / .pptx / .xlsx</span>
                </button>
              </div>

              {officeDirection === "pdf-to-office" && (
                <div className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                  <span className="px-2 text-[var(--text-muted)]">TARGET:</span>
                  {(["docx", "pptx", "xlsx"] as OfficeTargetFormat[]).map(
                    (fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setOfficeTargetFormat(fmt)}
                        className={`rounded px-2 py-1 uppercase transition-colors cursor-pointer ${
                          officeTargetFormat === fmt
                            ? "bg-[var(--bg-elevated)] font-semibold text-[#22C55E]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        .{fmt}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left 7 Cols: File Queue & Dropzone */}
            <div className="space-y-4 lg:col-span-7">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsOfficeDragActive(true);
                }}
                onDragLeave={() => setIsOfficeDragActive(false)}
                onDrop={handleOfficeDrop}
                onClick={() => officeInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    officeInputRef.current?.click();
                  }
                }}
                className={`wb-card flex flex-col items-center justify-center rounded-lg border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
                  isOfficeDragActive
                    ? "border-[#22C55E] bg-[var(--bg-elevated)]"
                    : "hover:border-[var(--border-hover)]"
                }`}
              >
                <input
                  ref={officeInputRef}
                  type="file"
                  multiple
                  accept={acceptedOfficeExtensions.map((e) => `.${e}`).join(",")}
                  onChange={handleOfficeInputChange}
                  className="hidden"
                />
                <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  <Upload className="h-4 w-4 text-[#22C55E]" />
                </div>
                <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
                  拖曳待轉換文件至此，或點擊加入佇列
                </p>
                <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                  ACCEPT:{" "}
                  {acceptedOfficeExtensions
                    .map((e) => `.${e.toUpperCase()}`)
                    .join(" / ")}
                </p>
              </div>

              <div className="wb-card overflow-hidden rounded-lg">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                    <span>// FILE_QUEUE</span>
                    <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[var(--text-primary)]">
                      {officeQueue.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={officeQueue.length === 0}
                    onClick={() => {
                      setOfficeQueue([]);
                      setOfficeStatus(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清空</span>
                  </button>
                </div>

                {officeQueue.length === 0 ? (
                  <div className="px-4 py-10 text-center font-mono text-xs text-[var(--text-muted)]">
                    [QUEUE_EMPTY // 尚未選擇任何檔案]
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {officeQueue.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 bg-[var(--bg-input)]/40 px-4 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#22C55E]">
                            .{item.ext}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                              {item.name}
                            </div>
                            <div className="font-mono text-[10px] text-[var(--text-muted)]">
                              {formatBytes(item.size)} -&gt; .
                              {officeDirection === "office-to-pdf"
                                ? "pdf"
                                : officeTargetFormat}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label="移除檔案"
                          onClick={() =>
                            setOfficeQueue((prev) =>
                              prev.filter((f) => f.id !== item.id)
                            )
                          }
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-red-500/60 hover:text-red-400 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Right 5 Cols: Backend Contract & Execution */}
            <div className="lg:col-span-5">
              <div className="wb-card rounded-lg p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-400">
                    <Server className="h-3 w-3" />
                    <span>[BACKEND_SERVICE_REQUIRED]</span>
                  </span>

                  {isOfficeApiConfigured ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#22C55E]">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>API_CONNECTED</span>
                    </span>
                  ) : (
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      ENV_UNSET
                    </span>
                  )}
                </div>

                {!isOfficeApiConfigured ? (
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)] space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[var(--text-primary)]">
                      <Terminal className="h-3.5 w-3.5 text-[#22C55E]" />
                      <span>// LIBREOFFICE / GOTENBERG CONNECTOR</span>
                    </div>
                    <p className="text-[var(--text-secondary)]">
                      Office 文件排版引擎無法在純瀏覽器端無損執行。請於專案根目錄的{" "}
                      <code className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[var(--text-primary)]">
                        .env.local
                      </code>{" "}
                      設定自架轉檔服務位址：
                    </p>
                    <pre className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 text-[11px] text-[#22C55E]">
{`NEXT_PUBLIC_OFFICE_API_URL=http://localhost:3001`}
                    </pre>
                    <div className="space-y-1 border-t border-[var(--border-subtle)] pt-2 text-[10px] text-[var(--text-muted)]">
                      <div>EXPECTED_CONTRACT:</div>
                      <div className="text-[var(--text-secondary)]">
                        POST &#36;&#123;apiUrl&#125;/convert
                      </div>
                      <div>Content-Type: multipart/form-data</div>
                      <div>Fields: file (File), targetFormat (pdf|docx|pptx|xlsx)</div>
                      <div>Response: application/octet-stream (Converted Blob)</div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 font-mono text-[11px] space-y-1">
                    <div className="text-[var(--text-muted)]">// ENDPOINT</div>
                    <div className="break-all text-[#22C55E]">
                      POST {officeApiUrl.replace(/\/+$/, "")}/convert
                    </div>
                    <div className="text-[var(--text-muted)]">
                      TARGET_FORMAT:{" "}
                      <span className="text-[var(--text-primary)] uppercase">
                        {officeDirection === "office-to-pdf"
                          ? "pdf"
                          : officeTargetFormat}
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    !isOfficeApiConfigured ||
                    officeQueue.length === 0 ||
                    isOfficeConverting
                  }
                  onClick={handleExecuteOfficeConvert}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#22C55E] px-4 py-2.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:opacity-40 cursor-pointer"
                >
                  {isOfficeConverting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>正在傳送至後端轉檔...</span>
                    </>
                  ) : isOfficeApiConfigured ? (
                    <>
                      <Download className="h-4 w-4" />
                      <span>執行後端轉換 ({officeQueue.length})</span>
                    </>
                  ) : (
                    <>
                      <Server className="h-4 w-4" />
                      <span>需先設定 NEXT_PUBLIC_OFFICE_API_URL</span>
                    </>
                  )}
                </button>

                {officeStatus && (
                  <div
                    className={`rounded-md border px-3 py-2 font-mono text-[11px] ${
                      officeStatus.type === "error"
                        ? "border-red-500/40 bg-red-500/10 text-red-400"
                        : officeStatus.type === "success"
                          ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {officeStatus.text}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </ToolShell>
  );
}
