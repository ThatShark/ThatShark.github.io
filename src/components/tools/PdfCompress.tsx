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
  Download,
  FileDown,
  FileText,
  Loader2,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ToolShell } from "@/components/tools/ToolShell";

type CompressionPreset = "light" | "balanced" | "extreme" | "custom";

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

interface CompressResult {
  blobUrl: string;
  originalSize: number;
  compressedSize: number;
  pageCount: number;
  filename: string;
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

export function PdfCompress() {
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

  useEffect(() => {
    return () => {
      compressRunIdRef.current += 1;
      if (compressBlobUrlRef.current) {
        URL.revokeObjectURL(compressBlobUrlRef.current);
        compressBlobUrlRef.current = null;
      }
    };
  }, []);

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

        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        }).promise;

        const jpegBlob = await canvasToJpegBlob(canvas, quality);
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());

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

  const savingsDeltaPct = compressResult
    ? ((compressResult.compressedSize - compressResult.originalSize) /
        Math.max(1, compressResult.originalSize)) *
      100
    : null;

  return (
    <ToolShell
      category="PDF"
      title="PDF 壓縮"
      description="純前端光柵重編碼 PDF 體積壓縮，支援預設檔位與 JPEG 品質／渲染倍率自訂微調。"
    >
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
                      單一 PDF · 本地端重編碼壓縮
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
                <span>壓縮參數</span>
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
    </ToolShell>
  );
}
