"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileText,
  Layers,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ToolShell } from "@/components/tools/ToolShell";

type CompareViewMode = "side-by-side" | "overlay-diff";

const ZOOM_OPTIONS = [0.8, 1.0, 1.25, 1.5] as const;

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

export function PdfCompare() {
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

  useEffect(() => {
    return () => {
      compareRenderIdRef.current += 1;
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

  useEffect(() => {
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
    docA,
    docB,
    currentPage,
    zoomScale,
    viewMode,
    diffThreshold,
    drawOverlayDiffFromBuffers,
  ]);

  const hasPageA = Boolean(docA && currentPage <= docA.numPages);
  const hasPageB = Boolean(docB && currentPage <= docB.numPages);

  return (
    <ToolShell
      category="PDF"
      title="PDF 比較"
      description="雙 PDF 文件同步翻頁並排檢視，以及像素級差異高亮比對。"
    >
      <div className="space-y-4">
        {/* Dual-Column Upload Zones */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(
            [
              {
                side: "A" as const,
                tag: "文件 A · 基準文件",
                doc: docA,
                loading: loadingSide.A,
                dragging: dragSide.A,
                inputRef: inputARef,
              },
              {
                side: "B" as const,
                tag: "文件 B · 比對文件",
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
                          僅限 PDF · 本地端處理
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
                <span className="text-[var(--text-muted)]">/ {maxPages}</span>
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
            <div className="text-xs text-[var(--text-muted)]">
              請在上方載入文件 A 與文件 B 以開始比對
            </div>
          </div>
        ) : viewMode === "side-by-side" ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Left Canvas Card */}
            <div className="wb-card overflow-hidden rounded-lg">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2 font-mono text-[11px]">
                <span className="truncate text-[var(--text-secondary)]">
                  文件 A {docA ? `· ${docA.name}` : "· 尚未載入"}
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
                    文件 A 僅有 {docA.numPages} 頁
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
                  文件 B {docB ? `· ${docB.name}` : "· 尚未載入"}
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
                    文件 B 僅有 {docB.numPages} 頁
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
                  像素差異高亮模式需同時載入文件 A 與文件 B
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
    </ToolShell>
  );
}
