"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  FileDown,
  FileText,
  Layers,
  Loader2,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ToolShell } from "@/components/tools/ToolShell";

type MainTab = "compress" | "compare";
type CompressionPreset = "light" | "balanced" | "extreme" | "custom";
type CompareViewMode = "side-by-side" | "overlay-diff";

interface PresetConfig {
  id: Exclude<CompressionPreset, "custom">;
  label: string;
  code: string;
  scale: number;
  quality: number;
  hint: string;
}

const PRESETS: PresetConfig[] = [
  {
    id: "light",
    label: "輕度",
    code: "LIGHT",
    scale: 1.5,
    quality: 0.82,
    hint: "高清晰度，輕度瘦身",
  },
  {
    id: "balanced",
    label: "平衡",
    code: "BALANCED",
    scale: 1.2,
    quality: 0.65,
    hint: "畫質與體積最佳平衡",
  },
  {
    id: "extreme",
    label: "極致",
    code: "EXTREME",
    scale: 0.9,
    quality: 0.42,
    hint: "最小體積，適合歸檔傳輸",
  },
];

const ZOOM_OPTIONS = [0.8, 1.0, 1.25, 1.5] as const;

interface CompressResult {
  blobUrl: string;
  originalSize: number;
  compressedSize: number;
  pageCount: number;
  filename: string;
}

interface LoadedCompareDoc {
  id: number;
  file: File;
  name: string;
  size: number;
  numPages: number;
  proxy: PDFDocumentProxy;
}

interface CachedPageBuffers {
  key: string;
  width: number;
  height: number;
  dataA: Uint8ClampedArray;
  dataB: Uint8ClampedArray;
  missingA: boolean;
  missingB: boolean;
}

async function loadPdfJs() {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  return pdfjsLib;
}

function formatBytes(bytes: number): string {
  if (bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function isPdfFile(file: File): boolean {
  return (
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf")
  );
}

function buildCompressedFilename(originalName: string): string {
  const base = originalName.replace(/\.pdf$/i, "");
  return `${base}-compressed.pdf`;
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Canvas JPEG 編碼失敗"));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality
    );
  });
}

async function destroyPdfDoc(doc: PDFDocumentProxy): Promise<void> {
  await doc.loadingTask.destroy().catch(() => {});
}

async function renderPageToOffscreenCanvas(
  proxy: PDFDocumentProxy,
  pageNumber: number,
  scale: number
): Promise<HTMLCanvasElement> {
  const page = await proxy.getPage(pageNumber);
  try {
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("無法初始化 Canvas 2D Context");
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return canvas;
  } finally {
    page.cleanup();
  }
}

export function PdfCompressCompare() {
  const [activeTab, setActiveTab] = useState<MainTab>("compress");

  // =========================================================================
  // TAB 1: PDF COMPRESS STATE
  // =========================================================================
  const [compressFile, setCompressFile] = useState<File | null>(null);
  const [compressPageCount, setCompressPageCount] = useState<number | null>(
    null
  );
  const [compressDragging, setCompressDragging] = useState(false);
  const [preset, setPreset] = useState<CompressionPreset>("balanced");
  const [quality, setQuality] = useState<number>(0.65);
  const [renderScale, setRenderScale] = useState<number>(1.2);
  const [isCompressing, setIsCompressing] = useState(false);
  const [compressProgress, setCompressProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [compressError, setCompressError] = useState<string | null>(null);
  const [compressResult, setCompressResult] = useState<CompressResult | null>(
    null
  );

  const compressInputRef = useRef<HTMLInputElement | null>(null);
  const compressBlobUrlRef = useRef<string | null>(null);
  const compressRunIdRef = useRef(0);

  // =========================================================================
  // TAB 2: PDF COMPARE STATE
  // =========================================================================
  const [docA, setDocA] = useState<LoadedCompareDoc | null>(null);
  const [docB, setDocB] = useState<LoadedCompareDoc | null>(null);
  const [loadingSide, setLoadingSide] = useState<{ A: boolean; B: boolean }>({
    A: false,
    B: false,
  });
  const [dragSide, setDragSide] = useState<{ A: boolean; B: boolean }>({
    A: false,
    B: false,
  });
  const [compareError, setCompareError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoomScale, setZoomScale] = useState<number>(1.0);
  const [viewMode, setViewMode] = useState<CompareViewMode>("side-by-side");
  const [diffThreshold, setDiffThreshold] = useState<number>(25);
  const [isRenderingCompare, setIsRenderingCompare] = useState(false);
  const [diffPercentage, setDiffPercentage] = useState<number | null>(null);

  const inputARef = useRef<HTMLInputElement | null>(null);
  const inputBRef = useRef<HTMLInputElement | null>(null);
  const canvasARef = useRef<HTMLCanvasElement | null>(null);
  const canvasBRef = useRef<HTMLCanvasElement | null>(null);
  const diffCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const docARef = useRef<LoadedCompareDoc | null>(null);
  const docBRef = useRef<LoadedCompareDoc | null>(null);
  const docIdCounterRef = useRef(0);
  const compareRenderIdRef = useRef(0);
  const overlayCacheRef = useRef<CachedPageBuffers | null>(null);

  // Cleanup all resources on unmount
  useEffect(() => {
    return () => {
      compressRunIdRef.current += 1;
      compareRenderIdRef.current += 1;
      if (compressBlobUrlRef.current) {
        URL.revokeObjectURL(compressBlobUrlRef.current);
        compressBlobUrlRef.current = null;
      }
      if (docARef.current) {
        void destroyPdfDoc(docARef.current.proxy);
        docARef.current = null;
      }
      if (docBRef.current) {
        void destroyPdfDoc(docBRef.current.proxy);
        docBRef.current = null;
      }
    };
  }, []);

  // =========================================================================
  // COMPRESS HANDLERS
  // =========================================================================
  const clearCompressResult = useCallback(() => {
    if (compressBlobUrlRef.current) {
      URL.revokeObjectURL(compressBlobUrlRef.current);
      compressBlobUrlRef.current = null;
    }
    setCompressResult(null);
  }, []);

  const handleSelectCompressFile = useCallback(
    async (file: File | null) => {
      if (!file) return;
      if (!isPdfFile(file)) {
        setCompressError("僅支援 PDF 檔案（.pdf），請重新選擇。");
        return;
      }

      compressRunIdRef.current += 1;
      clearCompressResult();
      setCompressError(null);
      setCompressProgress(null);
      setCompressFile(file);
      setCompressPageCount(null);

      try {
        const pdfjsLib = await loadPdfJs();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
        const pages = doc.numPages;
        await destroyPdfDoc(doc);
        setCompressPageCount(pages);
      } catch {
        setCompressError("無法讀取此 PDF，檔案可能已損毀或受密碼保護。");
        setCompressFile(null);
        setCompressPageCount(null);
      }
    },
    [clearCompressResult]
  );

  const handleClearCompressFile = useCallback(() => {
    compressRunIdRef.current += 1;
    clearCompressResult();
    setCompressFile(null);
    setCompressPageCount(null);
    setCompressError(null);
    setCompressProgress(null);
    setIsCompressing(false);
    if (compressInputRef.current) {
      compressInputRef.current.value = "";
    }
  }, [clearCompressResult]);

  const handleSelectPreset = (cfg: PresetConfig) => {
    setPreset(cfg.id);
    setRenderScale(cfg.scale);
    setQuality(cfg.quality);
  };

  const handleCompressPdf = async () => {
    if (!compressFile || isCompressing) return;

    const runId = ++compressRunIdRef.current;
    clearCompressResult();
    setCompressError(null);
    setIsCompressing(true);

    let srcDoc: PDFDocumentProxy | null = null;

    try {
      const [pdfjsLib, { PDFDocument }] = await Promise.all([
        loadPdfJs(),
        import("pdf-lib"),
      ]);

      const rawBytes = new Uint8Array(await compressFile.arrayBuffer());
      srcDoc = await pdfjsLib.getDocument({ data: rawBytes }).promise;

      const totalPages = srcDoc.numPages;
      setCompressPageCount(totalPages);
      setCompressProgress({ current: 0, total: totalPages });

      const outPdf = await PDFDocument.create();

      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        if (compressRunIdRef.current !== runId) {
          return;
        }

        setCompressProgress({ current: pageNum, total: totalPages });

        const page = await srcDoc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const renderViewport = page.getViewport({ scale: renderScale });

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          page.cleanup();
          throw new Error("無法初始化離屏 Canvas Context");
        }

        // White background so transparent PDFs don't render black in JPEG
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        }).promise;

        const jpegBlob = await canvasToJpegBlob(canvas, quality);
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());

        // Release per-page memory immediately
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;

        if (compressRunIdRef.current !== runId) {
          return;
        }

        const embeddedJpg = await outPdf.embedJpg(jpegBytes);
        const outPage = outPdf.addPage([
          baseViewport.width,
          baseViewport.height,
        ]);
        outPage.drawImage(embeddedJpg, {
          x: 0,
          y: 0,
          width: baseViewport.width,
          height: baseViewport.height,
        });
      }

      const savedBytes = await outPdf.save();
      if (compressRunIdRef.current !== runId) {
        return;
      }

      const outBlob = new Blob([new Uint8Array(savedBytes)], {
        type: "application/pdf",
      });
      const blobUrl = URL.createObjectURL(outBlob);
      compressBlobUrlRef.current = blobUrl;

      setCompressResult({
        blobUrl,
        originalSize: compressFile.size,
        compressedSize: outBlob.size,
        pageCount: totalPages,
        filename: buildCompressedFilename(compressFile.name),
      });
    } catch (err) {
      if (compressRunIdRef.current === runId) {
        const message =
          err instanceof Error
            ? err.message
            : "PDF 壓縮過程中發生未知錯誤，請重試。";
        setCompressError(message);
      }
    } finally {
      if (srcDoc) {
        await destroyPdfDoc(srcDoc);
      }
      if (compressRunIdRef.current === runId) {
        setIsCompressing(false);
        setCompressProgress(null);
      }
    }
  };

  const handleCompressDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setCompressDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    void handleSelectCompressFile(file);
  };

  // =========================================================================
  // COMPARE HANDLERS
  // =========================================================================
  const maxPages = Math.max(docA?.numPages ?? 0, docB?.numPages ?? 0);

  const handleLoadCompareDoc = useCallback(
    async (side: "A" | "B", file: File | null) => {
      if (!file) return;
      if (!isPdfFile(file)) {
        setCompareError(`文件 ${side} 僅支援 PDF 檔案（.pdf）。`);
        return;
      }

      setCompareError(null);
      setLoadingSide((prev) => ({ ...prev, [side]: true }));

      try {
        const pdfjsLib = await loadPdfJs();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const proxy = await pdfjsLib.getDocument({ data: bytes }).promise;

        const nextDoc: LoadedCompareDoc = {
          id: ++docIdCounterRef.current,
          file,
          name: file.name,
          size: file.size,
          numPages: proxy.numPages,
          proxy,
        };

        overlayCacheRef.current = null;

        if (side === "A") {
          const prev = docARef.current;
          docARef.current = nextDoc;
          setDocA(nextDoc);
          if (prev) void destroyPdfDoc(prev.proxy);
        } else {
          const prev = docBRef.current;
          docBRef.current = nextDoc;
          setDocB(nextDoc);
          if (prev) void destroyPdfDoc(prev.proxy);
        }

        setCurrentPage((p) => {
          const nextMax = Math.max(
            side === "A" ? nextDoc.numPages : (docARef.current?.numPages ?? 0),
            side === "B" ? nextDoc.numPages : (docBRef.current?.numPages ?? 0)
          );
          if (nextMax === 0) return 1;
          return Math.min(Math.max(1, p), nextMax);
        });
      } catch {
        setCompareError(
          `無法解析文件 ${side}（${file.name}），檔案可能已損毀或受密碼保護。`
        );
      } finally {
        setLoadingSide((prev) => ({ ...prev, [side]: false }));
      }
    },
    []
  );

  const handleClearCompareDoc = useCallback((side: "A" | "B") => {
    overlayCacheRef.current = null;
    setDiffPercentage(null);
    setCompareError(null);

    if (side === "A") {
      if (docARef.current) {
        void destroyPdfDoc(docARef.current.proxy);
        docARef.current = null;
      }
      setDocA(null);
      if (inputARef.current) inputARef.current.value = "";
      setCurrentPage((p) =>
        Math.min(p, Math.max(1, docBRef.current?.numPages ?? 1))
      );
    } else {
      if (docBRef.current) {
        void destroyPdfDoc(docBRef.current.proxy);
        docBRef.current = null;
      }
      setDocB(null);
      if (inputBRef.current) inputBRef.current.value = "";
      setCurrentPage((p) =>
        Math.min(p, Math.max(1, docARef.current?.numPages ?? 1))
      );
    }
  }, []);

  const handleSwapDocs = useCallback(() => {
    const prevA = docARef.current;
    const prevB = docBRef.current;
    docARef.current = prevB;
    docBRef.current = prevA;
    overlayCacheRef.current = null;
    setDocA(prevB);
    setDocB(prevA);
  }, []);

  const drawOverlayDiffFromBuffers = useCallback(
    (buffers: CachedPageBuffers, threshold: number) => {
      const target = diffCanvasRef.current;
      if (!target) return;

      const { width, height, dataA, dataB } = buffers;
      target.width = width;
      target.height = height;
      const ctx = target.getContext("2d");
      if (!ctx) return;

      const outImg = ctx.createImageData(width, height);
      const out = outImg.data;
      const totalPixels = width * height;
      let diffCount = 0;

      for (let i = 0; i < out.length; i += 4) {
        const rA = dataA[i];
        const gA = dataA[i + 1];
        const bA = dataA[i + 2];

        const rB = dataB[i];
        const gB = dataB[i + 1];
        const bB = dataB[i + 2];

        const delta = Math.max(
          Math.abs(rA - rB),
          Math.abs(gA - gB),
          Math.abs(bA - bB)
        );

        if (delta > threshold) {
          out[i] = 239;
          out[i + 1] = 68;
          out[i + 2] = 68;
          out[i + 3] = 255;
          diffCount += 1;
        } else {
          // Faded grayscale context so document structure remains legible
          const lum = 0.299 * rA + 0.587 * gA + 0.114 * bA;
          const faded = Math.round(255 - (255 - lum) * 0.32);
          out[i] = faded;
          out[i + 1] = faded;
          out[i + 2] = faded;
          out[i + 3] = 255;
        }
      }

      ctx.putImageData(outImg, 0, 0);
      const pct = totalPixels > 0 ? (diffCount / totalPixels) * 100 : 0;
      setDiffPercentage(pct);
    },
    []
  );

  // Render comparison canvases whenever tab, docs, page, zoom, or viewMode changes
  useEffect(() => {
    if (activeTab !== "compare") return;
    if (!docA && !docB) {
      setDiffPercentage(null);
      return;
    }

    const runId = ++compareRenderIdRef.current;

    const renderComparison = async () => {
      setIsRenderingCompare(true);
      setCompareError(null);

      try {
        const hasPageA = Boolean(docA && currentPage <= docA.numPages);
        const hasPageB = Boolean(docB && currentPage <= docB.numPages);

        if (viewMode === "side-by-side") {
          setDiffPercentage(null);

          const renderInto = async (
            doc: LoadedCompareDoc | null,
            hasPage: boolean,
            canvas: HTMLCanvasElement | null
          ) => {
            if (!doc || !hasPage || !canvas) return;
            const page = await doc.proxy.getPage(currentPage);
            try {
              if (compareRenderIdRef.current !== runId) return;
              const viewport = page.getViewport({ scale: zoomScale });
              canvas.width = Math.max(1, Math.floor(viewport.width));
              canvas.height = Math.max(1, Math.floor(viewport.height));
              const ctx = canvas.getContext("2d");
              if (!ctx) return;
              ctx.fillStyle = "#FFFFFF";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({ canvas, canvasContext: ctx, viewport })
                .promise;
            } finally {
              page.cleanup();
            }
          };

          await Promise.all([
            renderInto(docA, hasPageA, canvasARef.current),
            renderInto(docB, hasPageB, canvasBRef.current),
          ]);
        } else {
          // Overlay Diff mode
          if (!docA || !docB) {
            setDiffPercentage(null);
            return;
          }

          const cacheKey = `${docA.id}:${docB.id}:${currentPage}:${zoomScale}`;
          if (
            overlayCacheRef.current &&
            overlayCacheRef.current.key === cacheKey
          ) {
            drawOverlayDiffFromBuffers(overlayCacheRef.current, diffThreshold);
            return;
          }

          const [offA, offB] = await Promise.all([
            hasPageA
              ? renderPageToOffscreenCanvas(docA.proxy, currentPage, zoomScale)
              : Promise.resolve(null),
            hasPageB
              ? renderPageToOffscreenCanvas(docB.proxy, currentPage, zoomScale)
              : Promise.resolve(null),
          ]);

          if (compareRenderIdRef.current !== runId) {
            if (offA) {
              offA.width = 0;
              offA.height = 0;
            }
            if (offB) {
              offB.width = 0;
              offB.height = 0;
            }
            return;
          }

          const maxW = Math.max(offA?.width ?? 0, offB?.width ?? 0, 1);
          const maxH = Math.max(offA?.height ?? 0, offB?.height ?? 0, 1);

          const extractNormalized = (
            src: HTMLCanvasElement | null
          ): Uint8ClampedArray => {
            const norm = document.createElement("canvas");
            norm.width = maxW;
            norm.height = maxH;
            const nCtx = norm.getContext("2d");
            if (!nCtx) {
              throw new Error("無法建立像素比對緩衝區");
            }
            nCtx.fillStyle = "#FFFFFF";
            nCtx.fillRect(0, 0, maxW, maxH);
            if (src) {
              nCtx.drawImage(src, 0, 0);
            }
            const imgData = nCtx.getImageData(0, 0, maxW, maxH).data;
            norm.width = 0;
            norm.height = 0;
            return imgData;
          };

          const dataA = extractNormalized(offA);
          const dataB = extractNormalized(offB);

          if (offA) {
            offA.width = 0;
            offA.height = 0;
          }
          if (offB) {
            offB.width = 0;
            offB.height = 0;
          }

          if (compareRenderIdRef.current !== runId) return;

          const buffers: CachedPageBuffers = {
            key: cacheKey,
            width: maxW,
            height: maxH,
            dataA,
            dataB,
            missingA: !hasPageA,
            missingB: !hasPageB,
          };
          overlayCacheRef.current = buffers;
          drawOverlayDiffFromBuffers(buffers, diffThreshold);
        }
      } catch (err) {
        if (compareRenderIdRef.current === runId) {
          const message =
            err instanceof Error ? err.message : "渲染比對頁面時發生錯誤。";
          setCompareError(message);
        }
      } finally {
        if (compareRenderIdRef.current === runId) {
          setIsRenderingCompare(false);
        }
      }
    };

    void renderComparison();
  }, [
    activeTab,
    docA,
    docB,
    currentPage,
    zoomScale,
    viewMode,
    diffThreshold,
    drawOverlayDiffFromBuffers,
  ]);

  // =========================================================================
  // DERIVED METRICS
  // =========================================================================
  const savingsDeltaPct = compressResult
    ? ((compressResult.compressedSize - compressResult.originalSize) /
        Math.max(1, compressResult.originalSize)) *
      100
    : null;

  const hasPageA = Boolean(docA && currentPage <= docA.numPages);
  const hasPageB = Boolean(docB && currentPage <= docB.numPages);

  // =========================================================================
  // HEADER TAB SWITCHER (Matching Shark Hub TextProcessorTool pattern)
  // =========================================================================
  const tabSwitcher = (
    <div
      role="tablist"
      aria-label="PDF 壓縮與比較子功能"
      className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "compress"}
        onClick={() => setActiveTab("compress")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "compress"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <FileDown className="h-3.5 w-3.5" />
        <span>PDF 壓縮</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "compare"}
        onClick={() => setActiveTab("compare")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "compare"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Columns2 className="h-3.5 w-3.5" />
        <span>PDF 比較</span>
      </button>
    </div>
  );

  return (
    <ToolShell
      code="MOD_03"
      category="PDF_TOOLS"
      title="PDF 壓縮與比較"
      description="純前端光柵重編碼 PDF 體積壓縮，以及雙文件同步翻頁與像素級差異高亮比對。"
      status="READY"
      headerRight={tabSwitcher}
    >
      {activeTab === "compress" ? (
        <div className="space-y-4">
          {/* Top Bento Row: Upload + Compression Parameters */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left: Single PDF Dropzone */}
            <div className="wb-card flex flex-col rounded-lg lg:col-span-5">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5">
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  // SOURCE_PDF
                </span>
                {compressFile && (
                  <button
                    type="button"
                    onClick={handleClearCompressFile}
                    disabled={isCompressing}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清除</span>
                  </button>
                )}
              </div>

              <div className="flex flex-1 flex-col p-4">
                <input
                  ref={compressInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    void handleSelectCompressFile(file);
                  }}
                />

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!isCompressing) compressInputRef.current?.click();
                  }}
                  onKeyDown={(e) => {
                    if (
                      (e.key === "Enter" || e.key === " ") &&
                      !isCompressing
                    ) {
                      e.preventDefault();
                      compressInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setCompressDragging(true);
                  }}
                  onDragLeave={() => setCompressDragging(false)}
                  onDrop={handleCompressDrop}
                  className={`flex flex-1 flex-col items-center justify-center rounded-md border border-dashed p-6 text-center transition-colors cursor-pointer ${
                    compressDragging
                      ? "border-[#22C55E] bg-[#22C55E]/10"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
                  }`}
                >
                  {compressFile ? (
                    <div className="w-full space-y-3">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                        <FileText className="h-5 w-5 text-[#22C55E]" />
                      </div>
                      <div className="space-y-1">
                        <div className="truncate px-2 text-sm font-medium text-[var(--text-primary)]">
                          {compressFile.name}
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                            {formatBytes(compressFile.size)}
                          </span>
                          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                            {compressPageCount !== null
                              ? `${compressPageCount} PAGES`
                              : "READING..."}
                          </span>
                        </div>
                      </div>
                      <p className="font-mono text-[11px] text-[var(--text-muted)]">
                        點擊或拖放新檔案以替換
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                        <Upload className="h-4 w-4 text-[var(--text-secondary)]" />
                      </div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">
                        拖放 PDF 至此，或點擊選取檔案
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)]">
                        SINGLE_PDF // LOCAL_RASTER_REENCODE
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Presets + Fine-tune Sliders + Execute */}
            <div className="wb-card flex flex-col rounded-lg lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>// COMPRESSION_PARAMS</span>
                </span>
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  MODE:{" "}
                  {preset === "custom" ? "CUSTOM" : preset.toUpperCase()}
                </span>
              </div>

              <div className="flex flex-1 flex-col justify-between gap-5 p-4">
                {/* Preset Selector */}
                <div className="space-y-2">
                  <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    PRESET_PROFILE
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {PRESETS.map((cfg) => {
                      const active = preset === cfg.id;
                      return (
                        <button
                          key={cfg.id}
                          type="button"
                          disabled={isCompressing}
                          onClick={() => handleSelectPreset(cfg)}
                          className={`rounded-md border px-3 py-2.5 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? "border-[#22C55E] bg-[#22C55E] text-[#052E16]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--border-hover)]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold">
                              {cfg.label}
                            </span>
                            <span
                              className={`font-mono text-[10px] ${
                                active
                                  ? "text-[#052E16]/80"
                                  : "text-[var(--text-muted)]"
                              }`}
                            >
                              {cfg.code}
                            </span>
                          </div>
                          <div
                            className={`mt-1 font-mono text-[10px] ${
                              active
                                ? "text-[#052E16]/90"
                                : "text-[var(--text-secondary)]"
                            }`}
                          >
                            {Math.round(cfg.quality * 100)}% /{" "}
                            {cfg.scale.toFixed(1)}x
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fine-tune Sliders */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-[var(--text-secondary)]">
                        JPEG_QUALITY
                      </span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        {Math.round(quality * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={95}
                      step={1}
                      disabled={isCompressing}
                      value={Math.round(quality * 100)}
                      onChange={(e) => {
                        setQuality(Number(e.target.value) / 100);
                        setPreset("custom");
                      }}
                      className="mt-2.5 w-full accent-[#22C55E] cursor-pointer"
                    />
                    <div className="mt-1 flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                      <span>20%</span>
                      <span>95%</span>
                    </div>
                  </div>

                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-[var(--text-secondary)]">
                        RENDER_SCALE
                      </span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        {renderScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.7}
                      max={2.0}
                      step={0.05}
                      disabled={isCompressing}
                      value={renderScale}
                      onChange={(e) => {
                        setRenderScale(Number(e.target.value));
                        setPreset("custom");
                      }}
                      className="mt-2.5 w-full accent-[#22C55E] cursor-pointer"
                    />
                    <div className="mt-1 flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                      <span>0.70x</span>
                      <span>2.00x</span>
                    </div>
                  </div>
                </div>

                {/* Progress / Execute Bar */}
                <div className="space-y-2.5">
                  {compressProgress && (
                    <div className="space-y-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22C55E]" />
                          <span>
                            COMPRESSING PAGE {compressProgress.current} /{" "}
                            {compressProgress.total}
                          </span>
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {Math.round(
                            (compressProgress.current /
                              Math.max(1, compressProgress.total)) *
                              100
                          )}
                          %
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          className="h-full bg-[#22C55E] transition-all duration-150"
                          style={{
                            width: `${Math.round(
                              (compressProgress.current /
                                Math.max(1, compressProgress.total)) *
                                100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {compressError && (
                    <div className="flex items-center gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                      <span>{compressError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-mono text-[10px] text-[var(--text-muted)]">
                      NOTE: 每頁轉為白底 JPEG 後重建 PDF，保留原始頁面尺寸 (pt)
                    </p>
                    <button
                      type="button"
                      disabled={!compressFile || isCompressing}
                      onClick={() => void handleCompressPdf()}
                      className="inline-flex items-center gap-2 rounded-md bg-[#22C55E] px-4 py-2 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                    >
                      {isCompressing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>壓縮處理中...</span>
                        </>
                      ) : (
                        <>
                          <FileDown className="h-3.5 w-3.5" />
                          <span>
                            {compressResult ? "重新壓縮 PDF" : "開始壓縮 PDF"}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Results Bento Row */}
          {compressResult && savingsDeltaPct !== null && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="wb-card rounded-lg p-4">
                  <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    ORIGINAL_SIZE
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                    {formatBytes(compressResult.originalSize)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-secondary)]">
                    原始檔案體積（{compressResult.pageCount} 頁）
                  </div>
                </div>

                <div className="wb-card rounded-lg p-4">
                  <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    COMPRESSED_SIZE
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                    {formatBytes(compressResult.compressedSize)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-secondary)]">
                    重編碼後體積
                  </div>
                </div>

                <div className="wb-card rounded-lg p-4">
                  <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    SIZE_DELTA
                  </div>
                  <div
                    className={`mt-2 font-mono text-2xl font-semibold tracking-tight ${
                      savingsDeltaPct < 0
                        ? "text-[#22C55E]"
                        : savingsDeltaPct > 0
                          ? "text-[#F59E0B]"
                          : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {savingsDeltaPct > 0 ? "+" : ""}
                    {savingsDeltaPct.toFixed(1)}%
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-secondary)]">
                    {savingsDeltaPct < 0
                      ? `節省 ${formatBytes(
                          compressResult.originalSize -
                            compressResult.compressedSize
                        )}`
                      : savingsDeltaPct > 0
                        ? "光柵化後體積偏大，建議調低品質或倍率"
                        : "體積無變化"}
                  </div>
                </div>

                <div className="wb-card flex flex-col justify-between rounded-lg p-4">
                  <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    OUTPUT_ARTIFACT
                  </div>
                  <a
                    href={compressResult.blobUrl}
                    download={compressResult.filename}
                    className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#22C55E] px-3.5 py-2.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>下載壓縮 PDF</span>
                  </a>
                  <div className="mt-1.5 truncate font-mono text-[10px] text-[var(--text-muted)]">
                    {compressResult.filename}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Dual-Column Upload Zones */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {(
              [
                {
                  side: "A" as const,
                  tag: "DOCUMENT_A // 基準文件",
                  doc: docA,
                  loading: loadingSide.A,
                  dragging: dragSide.A,
                  inputRef: inputARef,
                },
                {
                  side: "B" as const,
                  tag: "DOCUMENT_B // 比對文件",
                  doc: docB,
                  loading: loadingSide.B,
                  dragging: dragSide.B,
                  inputRef: inputBRef,
                },
              ] as const
            ).map(({ side, tag, doc, loading, dragging, inputRef }) => (
              <div key={side} className="wb-card overflow-hidden rounded-lg">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5">
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {tag}
                  </span>
                  {doc && (
                    <button
                      type="button"
                      onClick={() => handleClearCompareDoc(side)}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>清除</span>
                    </button>
                  )}
                </div>

                <div className="p-3.5">
                  <input
                    ref={inputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      void handleLoadCompareDoc(side, file);
                    }}
                  />

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => inputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        inputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragSide((prev) => ({ ...prev, [side]: true }));
                    }}
                    onDragLeave={() =>
                      setDragSide((prev) => ({ ...prev, [side]: false }))
                    }
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragSide((prev) => ({ ...prev, [side]: false }));
                      const file = e.dataTransfer.files?.[0] ?? null;
                      void handleLoadCompareDoc(side, file);
                    }}
                    className={`flex items-center justify-between gap-3 rounded-md border border-dashed px-4 py-3.5 transition-colors cursor-pointer ${
                      dragging
                        ? "border-[#22C55E] bg-[#22C55E]/10"
                        : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
                    }`}
                  >
                    {loading ? (
                      <div className="flex items-center gap-2.5 font-mono text-xs text-[var(--text-secondary)]">
                        <Loader2 className="h-4 w-4 animate-spin text-[#22C55E]" />
                        <span>LOADING_PDF_{side}...</span>
                      </div>
                    ) : doc ? (
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                          <FileText className="h-4 w-4 text-[#22C55E]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {doc.name}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                            <span>{formatBytes(doc.size)}</span>
                            <span>/</span>
                            <span>{doc.numPages} PAGES</span>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
                          替換
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                          <Upload className="h-4 w-4 text-[var(--text-secondary)]" />
                        </div>
                        <div>
                          <div className="text-xs font-medium text-[var(--text-primary)]">
                            點擊或拖放載入文件 {side}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                            PDF_ONLY // LOCAL_MEM
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {compareError && (
            <div className="flex items-center gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
              <span>{compareError}</span>
            </div>
          )}

          {/* Synchronized Navigation & View Control Toolbar */}
          <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
            {/* Left: Page Nav + Swap */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5">
                <button
                  type="button"
                  aria-label="上一頁"
                  disabled={maxPages === 0 || currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="rounded p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>

                <div className="flex items-center gap-1.5 px-2 font-mono text-[11px] text-[var(--text-primary)]">
                  <span className="text-[var(--text-muted)]">PAGE</span>
                  {maxPages > 0 ? (
                    <select
                      aria-label="跳至頁碼"
                      value={currentPage}
                      onChange={(e) => setCurrentPage(Number(e.target.value))}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)] focus:outline-none cursor-pointer"
                    >
                      {Array.from({ length: maxPages }, (_, idx) => {
                        const pageNum = idx + 1;
                        return (
                          <option key={pageNum} value={pageNum}>
                            {pageNum}
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <span>0</span>
                  )}
                  <span className="text-[var(--text-muted)]">
                    / {maxPages}
                  </span>
                </div>

                <button
                  type="button"
                  aria-label="下一頁"
                  disabled={maxPages === 0 || currentPage >= maxPages}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(maxPages, p + 1))
                  }
                  className="rounded p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={!docA && !docB}
                onClick={handleSwapDocs}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ArrowLeftRight className="h-3 w-3" />
                <span>對調 A/B</span>
              </button>
            </div>

            {/* Right: Zoom Selector + View Mode Switcher */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                {ZOOM_OPTIONS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoomScale(z)}
                    className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                      zoomScale === z
                        ? "bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    }`}
                  >
                    {z.toFixed(z === 1.25 ? 2 : 1)}x
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setViewMode("side-by-side")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors cursor-pointer ${
                    viewMode === "side-by-side"
                      ? "bg-[#22C55E] font-semibold text-[#052E16]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                  <span>並排檢視</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("overlay-diff")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors cursor-pointer ${
                    viewMode === "overlay-diff"
                      ? "bg-[#22C55E] font-semibold text-[#052E16]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  <span>像素差異高亮</span>
                </button>
              </div>
            </div>
          </div>

          {/* Overlay Diff Sensitivity Bar */}
          {viewMode === "overlay-diff" && (
            <div className="wb-card flex flex-wrap items-center justify-between gap-4 rounded-lg px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  // DIFF_SENSITIVITY
                </span>
                <div className="flex items-center gap-2.5">
                  <input
                    type="range"
                    min={10}
                    max={80}
                    step={1}
                    value={diffThreshold}
                    onChange={(e) => setDiffThreshold(Number(e.target.value))}
                    className="w-36 accent-[#22C55E] cursor-pointer"
                  />
                  <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                    THRESHOLD: {diffThreshold}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#EF4444]" />
                  <span>DIFF_HIGHLIGHT</span>
                </span>
                {diffPercentage !== null && (
                  <span
                    className={`rounded border px-2.5 py-0.5 font-semibold ${
                      diffPercentage === 0
                        ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]"
                        : "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]"
                    }`}
                  >
                    DIFF_PIXELS: {diffPercentage.toFixed(2)}%
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Comparison Viewport */}
          {!docA && !docB ? (
            <div className="wb-card rounded-lg px-6 py-14 text-center">
              <div className="font-mono text-xs text-[var(--text-muted)]">
                [WAITING_FOR_DOCUMENTS // 請在上方載入 DOCUMENT_A 與 DOCUMENT_B
                以開始比對]
              </div>
            </div>
          ) : viewMode === "side-by-side" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Left Canvas Card */}
              <div className="wb-card overflow-hidden rounded-lg">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2 font-mono text-[11px]">
                  <span className="truncate text-[var(--text-secondary)]">
                    DOC_A {docA ? `// ${docA.name}` : "// UNLOADED"}
                  </span>
                  <span className="shrink-0 text-[var(--text-muted)]">
                    {docA ? `P.${currentPage} / ${docA.numPages}` : "--"}
                  </span>
                </div>
                <div className="relative flex min-h-[420px] items-start justify-center overflow-auto bg-[var(--bg-input)] p-4">
                  {!docA ? (
                    <div className="my-auto font-mono text-xs text-[var(--text-muted)]">
                      [NO_DOCUMENT_LOADED]
                    </div>
                  ) : !hasPageA ? (
                    <div className="my-auto rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 px-4 py-3 font-mono text-xs text-[var(--text-muted)]">
                      [NO_PAGE_IN_DOC] // 文件 A 僅有 {docA.numPages} 頁
                    </div>
                  ) : (
                    <canvas
                      ref={canvasARef}
                      className="max-w-none border border-[var(--border-subtle)] bg-white"
                    />
                  )}
                </div>
              </div>

              {/* Right Canvas Card */}
              <div className="wb-card overflow-hidden rounded-lg">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2 font-mono text-[11px]">
                  <span className="truncate text-[var(--text-secondary)]">
                    DOC_B {docB ? `// ${docB.name}` : "// UNLOADED"}
                  </span>
                  <span className="shrink-0 text-[var(--text-muted)]">
                    {docB ? `P.${currentPage} / ${docB.numPages}` : "--"}
                  </span>
                </div>
                <div className="relative flex min-h-[420px] items-start justify-center overflow-auto bg-[var(--bg-input)] p-4">
                  {!docB ? (
                    <div className="my-auto font-mono text-xs text-[var(--text-muted)]">
                      [NO_DOCUMENT_LOADED]
                    </div>
                  ) : !hasPageB ? (
                    <div className="my-auto rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 px-4 py-3 font-mono text-xs text-[var(--text-muted)]">
                      [NO_PAGE_IN_DOC] // 文件 B 僅有 {docB.numPages} 頁
                    </div>
                  ) : (
                    <canvas
                      ref={canvasBRef}
                      className="max-w-none border border-[var(--border-subtle)] bg-white"
                    />
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Overlay Diff Canvas Card */
            <div className="wb-card overflow-hidden rounded-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2 font-mono text-[11px]">
                <span className="text-[var(--text-secondary)]">
                  // PIXEL_DIFF_OVERLAY (PAGE {currentPage} / {maxPages})
                </span>
                <div className="flex items-center gap-2 text-[var(--text-muted)]">
                  {isRenderingCompare && (
                    <span className="inline-flex items-center gap-1 text-[#22C55E]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>COMPUTING...</span>
                    </span>
                  )}
                  {docA && !hasPageA && (
                    <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px]">
                      DOC_A: [NO_PAGE_IN_DOC]
                    </span>
                  )}
                  {docB && !hasPageB && (
                    <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px]">
                      DOC_B: [NO_PAGE_IN_DOC]
                    </span>
                  )}
                </div>
              </div>

              <div className="flex min-h-[460px] items-start justify-center overflow-auto bg-[var(--bg-input)] p-4">
                {!docA || !docB ? (
                  <div className="my-auto font-mono text-xs text-[var(--text-muted)]">
                    [NEED_BOTH_DOCUMENTS // 像素差異高亮模式需同時載入文件 A 與文件 B]
                  </div>
                ) : (
                  <canvas
                    ref={diffCanvasRef}
                    className="max-w-none border border-[var(--border-subtle)] bg-white"
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </ToolShell>
  );
}
