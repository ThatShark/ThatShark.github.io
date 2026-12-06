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
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FilePlus2,
  FileText,
  Grid2x2,
  Hash,
  Layers,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

interface SourcePdf {
  id: string;
  index: number;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

interface SourceFileMeta {
  id: string;
  index: number;
  name: string;
  size: number;
  pageCount: number;
}

interface PageItem {
  uid: string;
  sourceId: string;
  sourceIndex: number;
  sourceName: string;
  originalPageIndex: number;
  width: number;
  height: number;
  baseRotation: number;
  addedRotation: number;
}

type PageNumberPosition =
  | "bottom-center"
  | "bottom-right"
  | "bottom-left"
  | "top-right";

type PageNumberFormat = "slash" | "page" | "dash" | "padded";

type PreviewMode = "live" | "schematic";

interface PageNumberConfig {
  enabled: boolean;
  position: PageNumberPosition;
  format: PageNumberFormat;
  fontSize: number;
  startNumber: number;
}

interface ExportNotice {
  type: "success" | "error";
  message: string;
}

const POSITION_OPTIONS: Array<{ value: PageNumberPosition; label: string; code: string }> = [
  { value: "bottom-center", label: "底部置中", code: "BOT_CTR" },
  { value: "bottom-right", label: "底部右側", code: "BOT_RGT" },
  { value: "bottom-left", label: "底部左側", code: "BOT_LFT" },
  { value: "top-right", label: "頂部右側", code: "TOP_RGT" },
];

const FORMAT_OPTIONS: Array<{ value: PageNumberFormat; label: string; example: string }> = [
  { value: "slash", label: "1 / N", example: "1 / 12" },
  { value: "page", label: "Page 1", example: "Page 1" },
  { value: "dash", label: "- 1 -", example: "- 1 -" },
  { value: "padded", label: "01", example: "01" },
];

const AUTO_PREVIEW_LIMIT = 36;

function normalizeAngle(angle: number): number {
  const normalized = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  return normalized;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatPageNumberLabel(
  pageNumber: number,
  totalPages: number,
  format: PageNumberFormat
): string {
  switch (format) {
    case "slash":
      return `${pageNumber} / ${totalPages}`;
    case "page":
      return `Page ${pageNumber}`;
    case "dash":
      return `- ${pageNumber} -`;
    case "padded": {
      const digits = Math.max(2, String(totalPages).length);
      return String(pageNumber).padStart(digits, "0");
    }
  }
}

function drawPageNumberOnPage(
  page: PDFPage,
  text: string,
  font: PDFFont,
  fontSize: number,
  position: PageNumberPosition,
  finalAngle: number
): void {
  const { width: w, height: h } = page.getSize();
  const textWidth = font.widthOfTextAtSize(text, fontSize);
  const marginX = 28;
  const marginY = 20;
  const angle = normalizeAngle(finalAngle);

  let x = 0;
  let y = 0;

  if (angle === 0) {
    switch (position) {
      case "bottom-left":
        x = marginX;
        y = marginY;
        break;
      case "bottom-center":
        x = (w - textWidth) / 2;
        y = marginY;
        break;
      case "bottom-right":
        x = w - marginX - textWidth;
        y = marginY;
        break;
      case "top-right":
        x = w - marginX - textWidth;
        y = h - marginY - fontSize;
        break;
    }
  } else if (angle === 90) {
    switch (position) {
      case "bottom-left":
        x = w - marginY;
        y = marginX;
        break;
      case "bottom-center":
        x = w - marginY;
        y = (h - textWidth) / 2;
        break;
      case "bottom-right":
        x = w - marginY;
        y = h - marginX - textWidth;
        break;
      case "top-right":
        x = marginY + fontSize;
        y = h - marginX - textWidth;
        break;
    }
  } else if (angle === 180) {
    switch (position) {
      case "bottom-left":
        x = w - marginX;
        y = h - marginY;
        break;
      case "bottom-center":
        x = (w + textWidth) / 2;
        y = h - marginY;
        break;
      case "bottom-right":
        x = marginX + textWidth;
        y = h - marginY;
        break;
      case "top-right":
        x = marginX + textWidth;
        y = marginY + fontSize;
        break;
    }
  } else {
    // 270 degrees
    switch (position) {
      case "bottom-left":
        x = marginY;
        y = h - marginX;
        break;
      case "bottom-center":
        x = marginY;
        y = (h + textWidth) / 2;
        break;
      case "bottom-right":
        x = marginY;
        y = marginX + textWidth;
        break;
      case "top-right":
        x = w - marginY - fontSize;
        y = marginX + textWidth;
        break;
    }
  }

  page.drawText(text, {
    x,
    y,
    size: fontSize,
    font,
    color: rgb(0.24, 0.24, 0.27),
    rotate: degrees(angle),
  });
}

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function buildSinglePageBlobUrl(
  srcDoc: PDFDocument,
  pageIndex: number,
  rotationAngle?: number
): Promise<string> {
  const singleDoc = await PDFDocument.create();
  const [copiedPage] = await singleDoc.copyPages(srcDoc, [pageIndex]);
  if (typeof rotationAngle === "number") {
    copiedPage.setRotation(degrees(normalizeAngle(rotationAngle)));
  }
  singleDoc.addPage(copiedPage);
  const savedBytes = await singleDoc.save();
  const blob = new Blob([new Uint8Array(savedBytes)], { type: "application/pdf" });
  return URL.createObjectURL(blob);
}

export function PdfOrganizer() {
  const sourcesRef = useRef<Map<string, SourcePdf>>(new Map());
  const previewUrlsRef = useRef<Map<string, string>>(new Map());
  const sourceCounterRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceFiles, setSourceFiles] = useState<SourceFileMeta[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [previewMode, setPreviewMode] = useState<PreviewMode>("live");
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [draggedUid, setDraggedUid] = useState<string | null>(null);
  const [dragOverUid, setDragOverUid] = useState<string | null>(null);

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [lastExportBytes, setLastExportBytes] = useState<number | null>(null);
  const [notice, setNotice] = useState<ExportNotice | null>(null);

  const [outputFilename, setOutputFilename] = useState("merged-document.pdf");
  const [pageNumberConfig, setPageNumberConfig] = useState<PageNumberConfig>({
    enabled: false,
    position: "bottom-center",
    format: "slash",
    fontSize: 10,
    startNumber: 1,
  });

  const [inspectUid, setInspectUid] = useState<string | null>(null);
  const [inspectBlobUrl, setInspectBlobUrl] = useState<string | null>(null);
  const [isInspectLoading, setIsInspectLoading] = useState(false);

  // Revoke all preview URLs on unmount
  useEffect(() => {
    const urlsMap = previewUrlsRef.current;
    return () => {
      urlsMap.forEach((url) => URL.revokeObjectURL(url));
      urlsMap.clear();
    };
  }, []);

  // Build dedicated rotated PDF preview when inspecting a single page
  const inspectedPage = useMemo(
    () => (inspectUid ? pages.find((p) => p.uid === inspectUid) ?? null : null),
    [inspectUid, pages]
  );

  const inspectedIndex = useMemo(
    () => (inspectUid ? pages.findIndex((p) => p.uid === inspectUid) : -1),
    [inspectUid, pages]
  );

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    async function loadInspectPreview() {
      if (!inspectedPage) {
        setInspectBlobUrl(null);
        setIsInspectLoading(false);
        return;
      }

      const source = sourcesRef.current.get(inspectedPage.sourceId);
      if (!source) {
        setInspectBlobUrl(null);
        return;
      }

      setIsInspectLoading(true);
      try {
        const srcDoc = await PDFDocument.load(source.bytes, {
          ignoreEncryption: true,
        });
        const finalAngle = normalizeAngle(
          inspectedPage.baseRotation + inspectedPage.addedRotation
        );
        const url = await buildSinglePageBlobUrl(
          srcDoc,
          inspectedPage.originalPageIndex,
          finalAngle
        );
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setInspectBlobUrl(url);
      } catch {
        if (!cancelled) {
          setInspectBlobUrl(null);
        }
      } finally {
        if (!cancelled) {
          setIsInspectLoading(false);
        }
      }
    }

    void loadInspectPreview();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [inspectedPage]);

  // Close inspect modal with Escape key
  useEffect(() => {
    if (!inspectUid) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setInspectUid(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [inspectUid]);

  const pruneUnusedSources = useCallback((remainingPages: PageItem[]) => {
    const usedIds = new Set(remainingPages.map((p) => p.sourceId));
    sourcesRef.current.forEach((_, id) => {
      if (!usedIds.has(id)) {
        sourcesRef.current.delete(id);
      }
    });
    setSourceFiles((prev) => prev.filter((f) => usedIds.has(f.id)));
  }, []);

  const handleFilesAdded = useCallback(async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    );

    if (incoming.length === 0) {
      setNotice({
        type: "error",
        message: "僅支援 PDF 檔案（.pdf），請選擇有效的 PDF 文件。",
      });
      return;
    }

    setIsLoadingFiles(true);
    setNotice(null);

    const addedMetas: SourceFileMeta[] = [];
    const addedPages: PageItem[] = [];
    const generatedPreviews: Record<string, string> = {};
    const failedFiles: string[] = [];

    try {
      for (const file of incoming) {
        try {
          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          const pdfDoc = await PDFDocument.load(bytes, {
            ignoreEncryption: true,
          });
          const pageCount = pdfDoc.getPageCount();
          if (pageCount === 0) {
            failedFiles.push(`${file.name} (0 頁)`);
            continue;
          }

          sourceCounterRef.current += 1;
          const sourceIndex = sourceCounterRef.current;
          const sourceId = createId("src");

          sourcesRef.current.set(sourceId, {
            id: sourceId,
            index: sourceIndex,
            name: file.name,
            size: file.size,
            pageCount,
            bytes,
          });

          addedMetas.push({
            id: sourceId,
            index: sourceIndex,
            name: file.name,
            size: file.size,
            pageCount,
          });

          const docPages = pdfDoc.getPages();
          for (let i = 0; i < pageCount; i++) {
            const page = docPages[i];
            const { width, height } = page.getSize();
            const baseRotation = normalizeAngle(page.getRotation().angle);
            const uid = createId("pg");

            addedPages.push({
              uid,
              sourceId,
              sourceIndex,
              sourceName: file.name,
              originalPageIndex: i,
              width: Math.round(width),
              height: Math.round(height),
              baseRotation,
              addedRotation: 0,
            });

            if (previewUrlsRef.current.size < AUTO_PREVIEW_LIMIT) {
              try {
                const url = await buildSinglePageBlobUrl(pdfDoc, i);
                previewUrlsRef.current.set(uid, url);
                generatedPreviews[uid] = url;
              } catch {
                // Fallback to schematic card if single-page preview extraction fails
              }
            }
          }
        } catch {
          failedFiles.push(file.name);
        }
      }

      if (addedMetas.length > 0) {
        setSourceFiles((prev) => [...prev, ...addedMetas]);
        setPages((prev) => [...prev, ...addedPages]);
        setLastExportBytes(null);
      }

      if (Object.keys(generatedPreviews).length > 0) {
        setPreviewUrls((prev) => ({ ...prev, ...generatedPreviews }));
      }

      if (failedFiles.length > 0) {
        setNotice({
          type: "error",
          message: `部分檔案無法讀取或受密碼保護：${failedFiles.join(", ")}`,
        });
      } else if (addedPages.length > 0) {
        setNotice({
          type: "success",
          message: `已載入 ${addedMetas.length} 份 PDF，共新增 ${addedPages.length} 頁至工作區。`,
        });
      }
    } finally {
      setIsLoadingFiles(false);
    }
  }, []);

  const handleLoadSinglePreview = useCallback(async (page: PageItem) => {
    if (previewUrlsRef.current.has(page.uid)) return;
    const source = sourcesRef.current.get(page.sourceId);
    if (!source) return;
    try {
      const srcDoc = await PDFDocument.load(source.bytes, {
        ignoreEncryption: true,
      });
      const url = await buildSinglePageBlobUrl(srcDoc, page.originalPageIndex);
      previewUrlsRef.current.set(page.uid, url);
      setPreviewUrls((prev) => ({ ...prev, [page.uid]: url }));
    } catch {
      // Ignore preview generation failure; schematic remains visible
    }
  }, []);

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      void handleFilesAdded(event.target.files);
      event.target.value = "";
    }
  };

  const handleDropzoneDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isDraggingFiles) {
      setIsDraggingFiles(true);
    }
  };

  const handleDropzoneDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDraggingFiles(false);
  };

  const handleDropzoneDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingFiles(false);
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      void handleFilesAdded(event.dataTransfer.files);
    }
  };

  // Page reordering via HTML5 DnD
  const handleCardDragStart = (event: DragEvent<HTMLDivElement>, uid: string) => {
    setDraggedUid(uid);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", uid);
  };

  const handleCardDragOver = (event: DragEvent<HTMLDivElement>, targetUid: string) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (draggedUid && draggedUid !== targetUid && dragOverUid !== targetUid) {
      setDragOverUid(targetUid);
    }
  };

  const handleCardDrop = (event: DragEvent<HTMLDivElement>, targetUid: string) => {
    event.preventDefault();
    const sourceUid = draggedUid ?? event.dataTransfer.getData("text/plain");
    setDraggedUid(null);
    setDragOverUid(null);

    if (!sourceUid || sourceUid === targetUid) return;

    setPages((prev) => {
      const fromIdx = prev.findIndex((p) => p.uid === sourceUid);
      const toIdx = prev.findIndex((p) => p.uid === targetUid);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setLastExportBytes(null);
  };

  const handleCardDragEnd = () => {
    setDraggedUid(null);
    setDragOverUid(null);
  };

  const movePage = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(targetIndex, 0, item);
      return next;
    });
    setLastExportBytes(null);
  };

  const reverseOrder = () => {
    setPages((prev) => [...prev].reverse());
    setLastExportBytes(null);
  };

  const rotatePage = (uid: string, delta: 90 | -90) => {
    setPages((prev) =>
      prev.map((p) =>
        p.uid === uid
          ? { ...p, addedRotation: normalizeAngle(p.addedRotation + delta) }
          : p
      )
    );
    setLastExportBytes(null);
  };

  const rotateAllPages = (delta: 90 | -90) => {
    const applyToSelected = selectedUids.size > 0;
    setPages((prev) =>
      prev.map((p) =>
        !applyToSelected || selectedUids.has(p.uid)
          ? { ...p, addedRotation: normalizeAngle(p.addedRotation + delta) }
          : p
      )
    );
    setLastExportBytes(null);
  };

  const deletePage = (uid: string) => {
    const url = previewUrlsRef.current.get(uid);
    if (url) {
      URL.revokeObjectURL(url);
      previewUrlsRef.current.delete(uid);
      setPreviewUrls((prev) => {
        const next = { ...prev };
        delete next[uid];
        return next;
      });
    }

    if (inspectUid === uid) {
      setInspectUid(null);
    }

    setSelectedUids((prev) => {
      if (!prev.has(uid)) return prev;
      const next = new Set(prev);
      next.delete(uid);
      return next;
    });

    setPages((prev) => {
      const next = prev.filter((p) => p.uid !== uid);
      pruneUnusedSources(next);
      return next;
    });
    setLastExportBytes(null);
  };

  const deleteSelectedPages = () => {
    if (selectedUids.size === 0) return;

    const toDelete = new Set(selectedUids);
    toDelete.forEach((uid) => {
      const url = previewUrlsRef.current.get(uid);
      if (url) {
        URL.revokeObjectURL(url);
        previewUrlsRef.current.delete(uid);
      }
    });

    setPreviewUrls((prev) => {
      const next = { ...prev };
      toDelete.forEach((uid) => delete next[uid]);
      return next;
    });

    if (inspectUid && toDelete.has(inspectUid)) {
      setInspectUid(null);
    }

    setPages((prev) => {
      const next = prev.filter((p) => !toDelete.has(p.uid));
      pruneUnusedSources(next);
      return next;
    });
    setSelectedUids(new Set());
    setLastExportBytes(null);
  };

  const clearAll = () => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrlsRef.current.clear();
    sourcesRef.current.clear();
    sourceCounterRef.current = 0;

    setPreviewUrls({});
    setSourceFiles([]);
    setPages([]);
    setSelectedUids(new Set());
    setInspectUid(null);
    setLastExportBytes(null);
    setNotice(null);
  };

  const toggleSelectPage = (uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedUids.size === pages.length && pages.length > 0) {
      setSelectedUids(new Set());
    } else {
      setSelectedUids(new Set(pages.map((p) => p.uid)));
    }
  };

  const handleExportPdf = async () => {
    if (pages.length === 0 || isExporting) return;

    setIsExporting(true);
    setNotice(null);

    try {
      const outDoc = await PDFDocument.create();
      const loadedSources = new Map<string, PDFDocument>();
      const embeddedFont = pageNumberConfig.enabled
        ? await outDoc.embedFont(StandardFonts.Courier)
        : null;

      const totalPages = pages.length;
      const startNum = Math.max(1, Math.floor(pageNumberConfig.startNumber || 1));

      for (let i = 0; i < totalPages; i++) {
        const item = pages[i];
        const source = sourcesRef.current.get(item.sourceId);
        if (!source) {
          throw new Error(`找不到來源檔案 ${item.sourceName}`);
        }

        let srcDoc = loadedSources.get(item.sourceId);
        if (!srcDoc) {
          srcDoc = await PDFDocument.load(source.bytes, {
            ignoreEncryption: true,
          });
          loadedSources.set(item.sourceId, srcDoc);
        }

        const [copiedPage] = await outDoc.copyPages(srcDoc, [
          item.originalPageIndex,
        ]);

        const finalAngle = normalizeAngle(item.baseRotation + item.addedRotation);
        copiedPage.setRotation(degrees(finalAngle));

        if (pageNumberConfig.enabled && embeddedFont) {
          const displayNum = startNum + i;
          const totalDisplay = startNum + totalPages - 1;
          const label = formatPageNumberLabel(
            displayNum,
            totalDisplay,
            pageNumberConfig.format
          );
          drawPageNumberOnPage(
            copiedPage,
            label,
            embeddedFont,
            pageNumberConfig.fontSize,
            pageNumberConfig.position,
            finalAngle
          );
        }

        outDoc.addPage(copiedPage);
      }

      const savedBytes = await outDoc.save();
      const normalizedBytes = new Uint8Array(savedBytes);
      const blob = new Blob([normalizedBytes], { type: "application/pdf" });
      const downloadUrl = URL.createObjectURL(blob);

      const cleanName = outputFilename.trim() || "merged-document.pdf";
      const finalFilename = cleanName.toLowerCase().endsWith(".pdf")
        ? cleanName
        : `${cleanName}.pdf`;

      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = finalFilename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      window.setTimeout(() => {
        URL.revokeObjectURL(downloadUrl);
      }, 2000);

      setLastExportBytes(normalizedBytes.byteLength);
      setNotice({
        type: "success",
        message: `已匯出 ${finalFilename}（${totalPages} 頁，${formatBytes(normalizedBytes.byteLength)}）。`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "匯出 PDF 時發生未預期錯誤";
      setNotice({
        type: "error",
        message: `匯出失敗：${msg}`,
      });
    } finally {
      setIsExporting(false);
    }
  };

  const totalInputBytes = useMemo(
    () => sourceFiles.reduce((acc, f) => acc + f.size, 0),
    [sourceFiles]
  );

  const samplePageLabel = useMemo(() => {
    const startNum = Math.max(1, Math.floor(pageNumberConfig.startNumber || 1));
    const total = Math.max(pages.length, 1);
    return formatPageNumberLabel(
      startNum,
      startNum + total - 1,
      pageNumberConfig.format
    );
  }, [pageNumberConfig.format, pageNumberConfig.startNumber, pages.length]);

  const allSelected = pages.length > 0 && selectedUids.size === pages.length;

  return (
    <ToolShell
      code="MOD_01"
      category="PDF_TOOLS"
      title="PDF 整理與編輯"
      description="多檔拖曳合併、頁面預覽、拖曳排序、單頁旋轉、刪除與頁碼嵌入，全程於瀏覽器本地端處理。"
      status="READY"
      headerRight={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoadingFiles}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] disabled:opacity-50"
          >
            {isLoadingFiles ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22C55E]" />
            ) : (
              <FilePlus2 className="h-3.5 w-3.5 text-[#22C55E]" />
            )}
            <span>加入 PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={pages.length === 0 || isExporting}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#22C55E] px-3.5 py-2 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isExporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{isExporting ? "匯出中..." : "匯出 PDF"}</span>
          </button>
        </div>
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      <div className="flex flex-col gap-5">
        {/* Status / Error Banner */}
        {notice && (
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
              notice.type === "error"
                ? "border-red-500/40 bg-red-500/10 text-red-300"
                : "border-[#22C55E]/40 bg-[#22C55E]/10 text-[var(--text-primary)]"
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === "error" ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              ) : (
                <Check className="h-4 w-4 shrink-0 text-[#22C55E]" />
              )}
              <span>{notice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label="關閉訊息"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Top Bento Row: Upload Dropzone + Export / Stats */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Upload & Source Queue Card */}
          <div
            onDragOver={handleDropzoneDragOver}
            onDragLeave={handleDropzoneDragLeave}
            onDrop={handleDropzoneDrop}
            className={`wb-card rounded-lg p-4 lg:col-span-7 ${
              isDraggingFiles ? "border-[#22C55E] bg-[#22C55E]/5" : ""
            }`}
          >
            <div className="flex items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <span>// INPUT_QUEUE</span>
                <span className="text-[var(--border-hover)]">|</span>
                <span>MULTI_PDF_MERGE</span>
              </div>
              <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                {sourceFiles.length} FILES
              </span>
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-4 transition-colors ${
                pages.length === 0 ? "py-10" : "py-4"
              } ${
                isDraggingFiles
                  ? "border-[#22C55E] bg-[#22C55E]/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
              }`}
            >
              <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--text-primary)]">
                {isLoadingFiles ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#22C55E]" />
                ) : (
                  <Upload className="h-4 w-4 text-[#22C55E]" />
                )}
                <span>
                  {pages.length === 0
                    ? "拖曳一或多份 PDF 至此處，或點擊選擇檔案"
                    : "拖曳更多 PDF 至此處即可追加合併"}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                ACCEPT: application/pdf · LOCAL_MEMORY_ONLY · ZERO_UPLOAD
              </p>
            </div>

            {sourceFiles.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {sourceFiles.map((file) => (
                  <div
                    key={file.id}
                    className="inline-flex max-w-full items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px]"
                  >
                    <span className="font-mono font-semibold text-[#22C55E]">
                      F{file.index}
                    </span>
                    <span
                      className="max-w-[160px] truncate text-[var(--text-primary)]"
                      title={file.name}
                    >
                      {file.name}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {file.pageCount}P · {formatBytes(file.size)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Export & Summary Card */}
          <div className="wb-card flex flex-col justify-between gap-4 rounded-lg p-4 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between gap-2 pb-3">
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  // OUTPUT_SPEC
                </span>
                <span className="font-mono text-[10px] text-[#22C55E]">
                  {pages.length > 0 ? "READY_TO_BUILD" : "IDLE"}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    FILES
                  </div>
                  <div className="mt-0.5 font-mono text-base font-semibold text-[var(--text-primary)]">
                    {sourceFiles.length}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    PAGES
                  </div>
                  <div className="mt-0.5 font-mono text-base font-semibold text-[var(--text-primary)]">
                    {pages.length}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    {lastExportBytes !== null ? "OUT_SIZE" : "IN_SIZE"}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-sm font-semibold text-[var(--text-primary)]">
                    {lastExportBytes !== null
                      ? formatBytes(lastExportBytes)
                      : formatBytes(totalInputBytes)}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="pdf-output-filename"
                className="block font-mono text-[10px] tracking-wider text-[var(--text-muted)]"
              >
                OUTPUT_FILENAME
              </label>
              <div className="flex gap-2">
                <input
                  id="pdf-output-filename"
                  type="text"
                  value={outputFilename}
                  onChange={(e) => setOutputFilename(e.target.value)}
                  placeholder="merged-document.pdf"
                  className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none transition-colors focus:border-[#22C55E]"
                />
                <button
                  type="button"
                  onClick={() => void handleExportPdf()}
                  disabled={pages.length === 0 || isExporting}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#22C55E] px-4 py-2 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isExporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>匯出 PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Page Number Settings Bento Card */}
        <div className="wb-card rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Hash className="h-4 w-4 text-[#22C55E]" />
              <span className="text-sm font-medium text-[var(--text-primary)]">
                頁碼嵌入設定
              </span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                // STAMP_PAGE_NUMBERS
              </span>
            </div>

            <div className="flex items-center gap-3">
              {pageNumberConfig.enabled && (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 font-mono text-[11px] text-[#22C55E]">
                  PREVIEW: {samplePageLabel} · {pageNumberConfig.fontSize}pt
                </span>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={pageNumberConfig.enabled}
                onClick={() =>
                  setPageNumberConfig((prev) => ({
                    ...prev,
                    enabled: !prev.enabled,
                  }))
                }
                className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 font-mono text-xs transition-colors ${
                  pageNumberConfig.enabled
                    ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    pageNumberConfig.enabled ? "bg-[#22C55E]" : "bg-[var(--text-muted)]"
                  }`}
                />
                <span>{pageNumberConfig.enabled ? "加入頁碼：開啟" : "加入頁碼：關閉"}</span>
              </button>
            </div>
          </div>

          {pageNumberConfig.enabled && (
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 md:grid-cols-2 lg:grid-cols-4">
              {/* Position */}
              <div>
                <div className="mb-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                  POSITION // 位置
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {POSITION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setPageNumberConfig((prev) => ({
                          ...prev,
                          position: opt.value,
                        }))
                      }
                      className={`rounded border px-2 py-1.5 text-left text-xs transition-colors ${
                        pageNumberConfig.position === opt.value
                          ? "border-[#22C55E] bg-[#22C55E]/10 text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                      }`}
                    >
                      <div className="font-medium">{opt.label}</div>
                      <div className="font-mono text-[9px] text-[var(--text-muted)]">
                        {opt.code}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Format */}
              <div>
                <div className="mb-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                  FORMAT // 格式
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {FORMAT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setPageNumberConfig((prev) => ({
                          ...prev,
                          format: opt.value,
                        }))
                      }
                      className={`rounded border px-2 py-1.5 text-left font-mono text-xs transition-colors ${
                        pageNumberConfig.format === opt.value
                          ? "border-[#22C55E] bg-[#22C55E]/10 text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Font Size */}
              <div>
                <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
                  <span>FONT_SIZE // 字體大小</span>
                  <span className="text-[var(--text-primary)]">
                    {pageNumberConfig.fontSize} pt
                  </span>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                  <input
                    type="range"
                    min={8}
                    max={18}
                    step={1}
                    value={pageNumberConfig.fontSize}
                    onChange={(e) =>
                      setPageNumberConfig((prev) => ({
                        ...prev,
                        fontSize: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#22C55E]"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                    <span>8pt</span>
                    <span>13pt</span>
                    <span>18pt</span>
                  </div>
                </div>
              </div>

              {/* Start Number */}
              <div>
                <label
                  htmlFor="pdf-start-number"
                  className="mb-1.5 block font-mono text-[10px] text-[var(--text-muted)]"
                >
                  START_NUMBER // 起始頁碼
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="pdf-start-number"
                    type="number"
                    min={1}
                    max={9999}
                    value={pageNumberConfig.startNumber}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setPageNumberConfig((prev) => ({
                        ...prev,
                        startNumber: Number.isNaN(val) ? 1 : Math.max(1, val),
                      }));
                    }}
                    className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] outline-none focus:border-[#22C55E]"
                  />
                </div>
                <p className="mt-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                  FONT: StandardFonts.Courier
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Workspace Toolbar + Page Grid */}
        <div className="wb-card rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                // PAGE_CANVAS ({pages.length})
              </span>

              {pages.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                  >
                    {allSelected ? (
                      <CheckSquare className="h-3.5 w-3.5 text-[#22C55E]" />
                    ) : (
                      <Square className="h-3.5 w-3.5" />
                    )}
                    <span>{allSelected ? "取消全選" : "全選"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => rotateAllPages(90)}
                    className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>
                      {selectedUids.size > 0
                        ? `旋轉選取 (${selectedUids.size}) +90°`
                        : "全部旋轉 +90°"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={reverseOrder}
                    disabled={pages.length < 2}
                    className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    <span>反轉順序</span>
                  </button>

                  {selectedUids.size > 0 && (
                    <button
                      type="button"
                      onClick={deleteSelectedPages}
                      className="inline-flex items-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs text-red-300 transition-colors hover:border-red-500/70"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>刪除選取頁面 ({selectedUids.size})</span>
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Preview Mode Toggle */}
              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewMode("live")}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 transition-colors ${
                    previewMode === "live"
                      ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  <span>PREVIEW</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("schematic")}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 transition-colors ${
                    previewMode === "schematic"
                      ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Grid2x2 className="h-3 w-3" />
                  <span>SCHEMATIC</span>
                </button>
              </div>

              {pages.length > 0 && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-muted)] transition-colors hover:border-red-500/50 hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>清空全部</span>
                </button>
              )}
            </div>
          </div>

          {/* Empty State */}
          {pages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                <Layers className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
                尚無 PDF 頁面
              </p>
              <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
                將 PDF 檔案拖曳至上方區塊，即可檢視每頁縮圖、自由拖曳排序、單頁旋轉、刪除頁面或嵌入頁碼後匯出。
              </p>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {pages.map((page, idx) => {
                const isSelected = selectedUids.has(page.uid);
                const isDragTarget = dragOverUid === page.uid && draggedUid !== page.uid;
                const isDragged = draggedUid === page.uid;
                const blobUrl = previewUrls[page.uid];
                const effectiveAngle = normalizeAngle(
                  page.baseRotation + page.addedRotation
                );
                const isQuarterTurn =
                  page.addedRotation === 90 || page.addedRotation === 270;
                const startNum = Math.max(
                  1,
                  Math.floor(pageNumberConfig.startNumber || 1)
                );
                const pageNumPreview = formatPageNumberLabel(
                  startNum + idx,
                  startNum + pages.length - 1,
                  pageNumberConfig.format
                );

                return (
                  <div
                    key={page.uid}
                    draggable
                    onDragStart={(e) => handleCardDragStart(e, page.uid)}
                    onDragOver={(e) => handleCardDragOver(e, page.uid)}
                    onDragLeave={() => {
                      if (dragOverUid === page.uid) setDragOverUid(null);
                    }}
                    onDrop={(e) => handleCardDrop(e, page.uid)}
                    onDragEnd={handleCardDragEnd}
                    className={`group flex flex-col rounded-lg border bg-[var(--bg-input)] transition-colors ${
                      isDragTarget
                        ? "border-[#22C55E] ring-1 ring-[#22C55E]"
                        : isSelected
                          ? "border-[#22C55E]/70"
                          : "border-[var(--border-subtle)] hover:border-[var(--border-hover)]"
                    } ${isDragged ? "opacity-45" : "opacity-100"}`}
                  >
                    {/* Card Header */}
                    <div className="flex items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleSelectPage(page.uid)}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          aria-label={`選取第 ${idx + 1} 頁`}
                        >
                          {isSelected ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[#22C55E]" />
                          ) : (
                            <Square className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                          #{String(idx + 1).padStart(2, "0")}
                        </span>
                        <span
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                          title={`${page.sourceName} - 原始第 ${page.originalPageIndex + 1} 頁`}
                        >
                          F{page.sourceIndex}:P{page.originalPageIndex + 1}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        {page.addedRotation !== 0 && (
                          <span className="rounded bg-[#22C55E]/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#22C55E]">
                            +{page.addedRotation}°
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setInspectUid(page.uid)}
                          className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                          title="放大檢視"
                          aria-label="放大檢視"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Thumbnail Viewport */}
                    <div className="relative flex h-52 w-full cursor-grab items-center justify-center overflow-hidden bg-[var(--bg-canvas)] p-3 active:cursor-grabbing">
                      {previewMode === "live" && blobUrl ? (
                        <div
                          className="relative flex h-full w-full items-center justify-center transition-transform duration-200"
                          style={{
                            transform: `rotate(${page.addedRotation}deg) scale(${
                              isQuarterTurn ? 0.74 : 1
                            })`,
                          }}
                        >
                          <div
                            className="relative h-full max-w-full overflow-hidden rounded-sm border border-[var(--border-subtle)] bg-white"
                            style={{
                              aspectRatio: `${page.width} / ${page.height}`,
                            }}
                          >
                            <iframe
                              src={`${blobUrl}#toolbar=0&navpanes=0&scrollbar=0&view=Fit`}
                              title={`${page.sourceName} Page ${page.originalPageIndex + 1}`}
                              tabIndex={-1}
                              className="pointer-events-none h-full w-full border-0"
                            />
                          </div>
                        </div>
                      ) : (
                        <div
                          className="relative flex flex-col items-center justify-between rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 transition-transform duration-200"
                          style={{
                            aspectRatio: `${page.width} / ${page.height}`,
                            height: "100%",
                            maxWidth: "100%",
                            transform: `rotate(${page.addedRotation}deg) scale(${
                              isQuarterTurn ? 0.74 : 1
                            })`,
                          }}
                        >
                          <div className="flex w-full items-center justify-between font-mono text-[9px] text-[var(--text-muted)]">
                            <span>F{page.sourceIndex}</span>
                            <span>P.{page.originalPageIndex + 1}</span>
                          </div>
                          <div className="flex flex-col items-center gap-1.5 text-center">
                            <FileText className="h-6 w-6 text-[var(--text-muted)]" />
                            <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                              {page.width} × {page.height} pt
                            </span>
                            {previewMode === "live" && !blobUrl && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleLoadSinglePreview(page);
                                }}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[9px] text-[#22C55E] hover:border-[#22C55E]"
                              >
                                載入縮圖
                              </button>
                            )}
                          </div>
                          <div className="w-full space-y-1 opacity-30">
                            <div className="h-1 w-full rounded bg-[var(--text-muted)]" />
                            <div className="h-1 w-3/4 rounded bg-[var(--text-muted)]" />
                          </div>
                        </div>
                      )}

                      {/* Optional Page Number Overlay Badge */}
                      {pageNumberConfig.enabled && (
                        <span
                          className={`pointer-events-none absolute rounded bg-[var(--bg-card)]/90 px-1.5 py-0.5 font-mono text-[9px] text-[#22C55E] border border-[#22C55E]/40 ${
                            pageNumberConfig.position === "top-right"
                              ? "right-2 top-2"
                              : pageNumberConfig.position === "bottom-left"
                                ? "bottom-2 left-2"
                                : pageNumberConfig.position === "bottom-right"
                                  ? "bottom-2 right-2"
                                  : "bottom-2 left-1/2 -translate-x-1/2"
                          }`}
                        >
                          {pageNumPreview}
                        </span>
                      )}
                    </div>

                    {/* Metadata Line */}
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-2.5 py-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                      <span className="truncate" title={page.sourceName}>
                        {page.sourceName}
                      </span>
                      <span className="shrink-0">
                        {page.width}×{page.height} · {effectiveAngle}°
                      </span>
                    </div>

                    {/* Card Action Bar */}
                    <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 rounded-b-lg">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => movePage(idx, -1)}
                          disabled={idx === 0}
                          className="rounded p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-30"
                          title="往前移動"
                          aria-label="往前移動"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => movePage(idx, 1)}
                          disabled={idx === pages.length - 1}
                          className="rounded p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-30"
                          title="往後移動"
                          aria-label="往後移動"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => rotatePage(page.uid, -90)}
                          className="rounded p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                          title="逆時針旋轉 90°"
                          aria-label="逆時針旋轉 90°"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => rotatePage(page.uid, 90)}
                          className="rounded p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                          title="順時針旋轉 90°"
                          aria-label="順時針旋轉 90°"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePage(page.uid)}
                          className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-red-500/15 hover:text-red-400"
                          title="刪除此頁"
                          aria-label="刪除此頁"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Inspect Single Page Modal */}
      {inspectedPage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setInspectUid(null)}
        >
          <div
            className="wb-card flex h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2 font-mono text-xs">
                <span className="font-semibold text-[#22C55E]">
                  INSPECT #{String(inspectedIndex + 1).padStart(2, "0")}
                </span>
                <span className="text-[var(--text-muted)]">/</span>
                <span className="truncate text-[var(--text-primary)]">
                  {inspectedPage.sourceName}
                </span>
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                  ORIG P.{inspectedPage.originalPageIndex + 1} ·{" "}
                  {inspectedPage.width}×{inspectedPage.height} pt ·{" "}
                  {normalizeAngle(
                    inspectedPage.baseRotation + inspectedPage.addedRotation
                  )}
                  °
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={inspectedIndex <= 0}
                  onClick={() => {
                    if (inspectedIndex > 0) {
                      setInspectUid(pages[inspectedIndex - 1].uid);
                    }
                  }}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                  title="上一頁"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={inspectedIndex >= pages.length - 1}
                  onClick={() => {
                    if (inspectedIndex < pages.length - 1) {
                      setInspectUid(pages[inspectedIndex + 1].uid);
                    }
                  }}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                  title="下一頁"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => rotatePage(inspectedPage.uid, -90)}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                  title="逆時針旋轉 90°"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => rotatePage(inspectedPage.uid, 90)}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                  title="順時針旋轉 90°"
                >
                  <RotateCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => deletePage(inspectedPage.uid)}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-muted)] hover:border-red-500/50 hover:text-red-400"
                  title="刪除此頁"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setInspectUid(null)}
                  className="ml-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                  title="關閉 (Esc)"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Viewer */}
            <div className="relative flex-1 bg-[var(--bg-canvas)]">
              {isInspectLoading ? (
                <div className="flex h-full items-center justify-center gap-2 font-mono text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#22C55E]" />
                  <span>RENDERING_PAGE_PREVIEW...</span>
                </div>
              ) : inspectBlobUrl ? (
                <iframe
                  src={`${inspectBlobUrl}#toolbar=1&navpanes=0&view=FitH`}
                  title={`Inspect ${inspectedPage.sourceName}`}
                  className="h-full w-full border-0"
                />
              ) : (
                <div className="flex h-full items-center justify-center font-mono text-xs text-[var(--text-muted)]">
                  無法載入此頁預覽
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </ToolShell>
  );
}

export default PdfOrganizer;
