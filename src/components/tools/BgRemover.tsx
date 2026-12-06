"use client";
/* eslint-disable @next/next/no-img-element */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Columns2,
  Cpu,
  Download,
  Eye,
  Image as ImageIcon,
  Layers,
  Loader2,
  MoveHorizontal,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

type ProcessStatus = "IDLE" | "LOADING_MODEL" | "PROCESSING" | "DONE" | "ERROR";
type ModelVariant = "isnet_quint8" | "isnet_fp16" | "isnet";
type ViewMode = "compare" | "result";
type BgPresetId = "checker" | "white" | "black" | "green" | "blue" | "red" | "custom";

interface SourceImageMeta {
  file: File;
  url: string;
  name: string;
  size: number;
  width: number;
  height: number;
  type: string;
}

interface ResultImageMeta {
  blob: Blob;
  url: string;
  size: number;
  elapsedMs: number;
  model: ModelVariant;
}

interface LogEntry {
  id: number;
  time: string;
  tag: string;
  message: string;
}

const MODEL_OPTIONS: {
  id: ModelVariant;
  label: string;
  badge: string;
  detail: string;
}[] = [
  {
    id: "isnet_quint8",
    label: "ISNET_QUINT8",
    badge: "FAST // ~40MB",
    detail: "8-bit 量化輕量模型，下載與推論最快",
  },
  {
    id: "isnet_fp16",
    label: "ISNET_FP16",
    badge: "BALANCED // ~80MB",
    detail: "半精度平衡模型，細節與速度兼具（推薦）",
  },
  {
    id: "isnet",
    label: "ISNET_FULL",
    badge: "PRECISION // ~160MB",
    detail: "完整精度模型，適合複雜髮絲與精細邊緣",
  },
];

const BG_PRESETS: {
  id: Exclude<BgPresetId, "custom">;
  label: string;
  hex?: string;
}[] = [
  { id: "checker", label: "透明" },
  { id: "white", label: "純白", hex: "#FFFFFF" },
  { id: "black", label: "純黑", hex: "#000000" },
  { id: "green", label: "綠幕", hex: "#22C55E" },
  { id: "blue", label: "藍幕", hex: "#3B82F6" },
  { id: "red", label: "紅底", hex: "#EF4444" },
];

// Crisp SVG checkerboard data URI for transparent alpha preview (zero CSS gradients)
const CHECKERBOARD_DATA_URI = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' fill='%2318181b'/%3E%3Crect width='8' height='8' fill='%2327272a'/%3E%3Crect x='8' y='8' width='8' height='8' fill='%2327272a'/%3E%3C/svg%3E")`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatTimestamp(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx <= 0) return filename || "image";
  return filename.slice(0, idx);
}

function loadImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      reject(new Error("無法解析圖片尺寸，請確認檔案格式是否有效。"));
    };
    img.src = url;
  });
}

export function BgRemover() {
  const [source, setSource] = useState<SourceImageMeta | null>(null);
  const [result, setResult] = useState<ResultImageMeta | null>(null);
  const [status, setStatus] = useState<ProcessStatus>("IDLE");
  const [model, setModel] = useState<ModelVariant>("isnet_fp16");
  const [progress, setProgress] = useState<number>(0);
  const [progressKey, setProgressKey] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>("compare");
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [isDraggingSlider, setIsDraggingSlider] = useState<boolean>(false);

  const [bgPreset, setBgPreset] = useState<BgPresetId>("checker");
  const [customColor, setCustomColor] = useState<string>("#18181B");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const runIdRef = useRef<number>(0);
  const logCounterRef = useRef<number>(0);

  const appendLog = useCallback((tag: string, message: string) => {
    logCounterRef.current += 1;
    const entry: LogEntry = {
      id: logCounterRef.current,
      time: formatTimestamp(),
      tag,
      message,
    };
    setLogs((prev) => [...prev.slice(-14), entry]);
  }, []);

  const revokeUrl = useCallback((ref: { current: string | null }) => {
    if (ref.current) {
      URL.revokeObjectURL(ref.current);
      ref.current = null;
    }
  }, []);

  // Cleanup all object URLs on unmount
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      if (sourceUrlRef.current) {
        URL.revokeObjectURL(sourceUrlRef.current);
        sourceUrlRef.current = null;
      }
      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
        resultUrlRef.current = null;
      }
    };
  }, []);

  const loadImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) {
        setErrorMessage("僅支援圖片格式（PNG、JPG、WebP、BMP 等）。");
        setStatus("ERROR");
        return;
      }

      // Invalidate any in-flight removal run
      runIdRef.current += 1;

      const nextUrl = URL.createObjectURL(file);
      try {
        const { width, height } = await loadImageDimensions(nextUrl);

        revokeUrl(sourceUrlRef);
        revokeUrl(resultUrlRef);
        sourceUrlRef.current = nextUrl;

        const safeName =
          file.name && file.name.trim().length > 0
            ? file.name
            : `clipboard_${Date.now()}.png`;

        setSource({
          file,
          url: nextUrl,
          name: safeName,
          size: file.size,
          width,
          height,
          type: file.type || "image/png",
        });
        setResult(null);
        setStatus("IDLE");
        setProgress(0);
        setProgressKey("");
        setErrorMessage(null);
        setSliderPos(50);
        setViewMode("compare");
        setLogs([]);
        appendLog(
          "LOAD",
          `${safeName} (${width}x${height}, ${formatBytes(file.size)})`
        );
      } catch (err) {
        URL.revokeObjectURL(nextUrl);
        setErrorMessage(
          err instanceof Error ? err.message : "讀取圖片失敗，請重試。"
        );
        setStatus("ERROR");
      }
    },
    [appendLog, revokeUrl]
  );

  // Global Ctrl+V paste listener
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const pastedFile = item.getAsFile();
          if (pastedFile) {
            event.preventDefault();
            void loadImageFile(pastedFile);
            return;
          }
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => {
      window.removeEventListener("paste", handlePaste);
    };
  }, [loadImageFile]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void loadImageFile(file);
    }
    // Reset input so selecting the same file again still triggers onChange
    event.target.value = "";
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingFile(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void loadImageFile(file);
    }
  };

  const handleReset = () => {
    runIdRef.current += 1;
    revokeUrl(sourceUrlRef);
    revokeUrl(resultUrlRef);
    setSource(null);
    setResult(null);
    setStatus("IDLE");
    setProgress(0);
    setProgressKey("");
    setErrorMessage(null);
    setLogs([]);
    setSliderPos(50);
    setViewMode("compare");
  };

  const runRemoval = useCallback(async () => {
    if (!source) return;

    const currentRunId = runIdRef.current + 1;
    runIdRef.current = currentRunId;

    revokeUrl(resultUrlRef);
    setResult(null);
    setErrorMessage(null);
    setStatus("LOADING_MODEL");
    setProgress(2);
    setProgressKey("init:runtime");
    appendLog("INIT", `啟動本地 ONNX 推論引擎 (model=${model})`);

    const startTime = performance.now();
    let lastLoggedKey = "";

    try {
      // Dynamic import to prevent Next.js SSR / Node bundling errors
      const { removeBackground } = await import("@imgly/background-removal");

      if (runIdRef.current !== currentRunId) return;

      const outputBlob = await removeBackground(source.file, {
        model,
        output: {
          format: "image/png",
          quality: 1,
        },
        progress: (key: string, current: number, total: number) => {
          if (runIdRef.current !== currentRunId) return;

          const ratio =
            total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
          const isComputeStage =
            key.startsWith("compute:") || key.includes("inference");

          if (isComputeStage) {
            setStatus("PROCESSING");
            // Map inference progress into 70% -> 98% range
            const pct = Math.round(70 + ratio * 28);
            setProgress((prev) => Math.max(prev, pct));
          } else {
            setStatus("LOADING_MODEL");
            // Map fetch / model load progress into 5% -> 70% range
            const pct = Math.round(5 + ratio * 65);
            setProgress((prev) => Math.max(prev, pct));
          }

          setProgressKey(key);

          if (key !== lastLoggedKey) {
            lastLoggedKey = key;
            appendLog(
              isComputeStage ? "PROC" : "FETCH",
              `${key}${total > 0 ? ` (${formatBytes(total)})` : ""}`
            );
          }
        },
      });

      if (runIdRef.current !== currentRunId) return;

      const elapsedMs = performance.now() - startTime;
      const outUrl = URL.createObjectURL(outputBlob);
      revokeUrl(resultUrlRef);
      resultUrlRef.current = outUrl;

      setResult({
        blob: outputBlob,
        url: outUrl,
        size: outputBlob.size,
        elapsedMs,
        model,
      });
      setProgress(100);
      setProgressKey("complete:image/png");
      setStatus("DONE");
      setSliderPos(50);
      appendLog(
        "DONE",
        `去背完成 // ${formatBytes(outputBlob.size)} // 耗時 ${formatDuration(elapsedMs)}`
      );
    } catch (err) {
      if (runIdRef.current !== currentRunId) return;
      const msg =
        err instanceof Error
          ? err.message
          : "模型載入或推論過程發生未知錯誤，請確認網路連線（首次需下載模型）或改選輕量模型重試。";
      setErrorMessage(msg);
      setStatus("ERROR");
      appendLog("ERR", msg);
    }
  }, [appendLog, model, revokeUrl, source]);

  const handleDownload = () => {
    if (!result || !source) return;
    const anchor = document.createElement("a");
    anchor.href = result.url;
    anchor.download = `${stripExtension(source.name)}_nobg.png`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  // Interactive Before / After Slider Pointer Handlers
  const updateSliderFromClientX = useCallback((clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rawPct = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(100, Math.max(0, rawPct));
    setSliderPos(Math.round(clamped * 10) / 10);
  }, []);

  const handleSliderPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>
  ) => {
    if (viewMode !== "compare" || !result) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDraggingSlider(true);
    updateSliderFromClientX(event.clientX);
  };

  const handleSliderPointerMove = (
    event: ReactPointerEvent<HTMLDivElement>
  ) => {
    if (!isDraggingSlider) return;
    updateSliderFromClientX(event.clientX);
  };

  const handleSliderPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingSlider) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDraggingSlider(false);
  };

  const handleSliderKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (viewMode !== "compare" || !result) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setSliderPos((prev) => Math.max(0, Math.round(prev - 2)));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setSliderPos((prev) => Math.min(100, Math.round(prev + 2)));
    } else if (event.key === "Home") {
      event.preventDefault();
      setSliderPos(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setSliderPos(100);
    }
  };

  const isBusy = status === "LOADING_MODEL" || status === "PROCESSING";

  const previewBackdropStyle = (() => {
    if (bgPreset === "checker") {
      return {
        backgroundImage: CHECKERBOARD_DATA_URI,
        backgroundRepeat: "repeat",
        backgroundSize: "16px 16px",
      };
    }
    if (bgPreset === "custom") {
      return { backgroundColor: customColor };
    }
    const found = BG_PRESETS.find((item) => item.id === bgPreset);
    return { backgroundColor: found?.hex ?? "#18181B" };
  })();

  const activeBgHexLabel = (() => {
    if (bgPreset === "checker") return "ALPHA_GRID";
    if (bgPreset === "custom") return customColor.toUpperCase();
    const found = BG_PRESETS.find((item) => item.id === bgPreset);
    return found?.hex ?? "ALPHA_GRID";
  })();

  const statusBadgeColor =
    status === "DONE"
      ? "text-[#22C55E] border-[#22C55E]/40 bg-[#22C55E]/10"
      : status === "ERROR"
        ? "text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10"
        : isBusy
          ? "text-[#22C55E] border-[#22C55E]/40 bg-[var(--bg-elevated)]"
          : "text-[var(--text-muted)] border-[var(--border-subtle)] bg-[var(--bg-elevated)]";

  const headerRight = (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
      {source && (
        <>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            更換圖片
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-1.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            清除重來
          </button>
        </>
      )}
    </div>
  );

  return (
    <ToolShell
      code="MOD_05"
      category="IMAGE_TOOLS"
      title="AI 去背"
      description="100% 瀏覽器本地端 ONNX / WASM AI 背景移除工具，支援左右對比檢視、背景色預覽與透明 PNG 匯出。"
      status="READY"
      headerRight={headerRight}
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: Main Preview / Dropzone Stage */}
        <div className="flex flex-col gap-5 lg:col-span-8">
          {!source ? (
            /* Empty Upload / Drop / Paste Zone */
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`wb-card group flex min-h-[420px] cursor-pointer flex-col items-center justify-center rounded-lg border-dashed p-8 text-center transition-colors ${
                isDraggingFile
                  ? "border-[#22C55E] bg-[var(--bg-elevated)]"
                  : "border-[var(--border-subtle)] hover:border-[var(--border-hover)]"
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors group-hover:border-[#22C55E] group-hover:text-[#22C55E]">
                <Upload className="h-5 w-5" />
              </div>

              <div className="mt-4 font-mono text-xs tracking-wider text-[#22C55E]">
                &gt; DROP_IMAGE_HERE // CLICK_OR_PASTE
              </div>

              <h2 className="mt-2 text-base font-medium text-[var(--text-primary)]">
                拖曳圖片至此，點擊選檔，或按 Ctrl+V 直接貼上
              </h2>

              <p className="mt-1.5 max-w-md text-xs text-[var(--text-secondary)]">
                支援 PNG、JPG、WebP 等常見格式。所有 AI 推論完全在瀏覽器本地端
                ONNX / WASM 執行，圖片絕不上傳至任何伺服器。
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1">
                  <ImageIcon className="h-3 w-3 text-[#22C55E]" />
                  PNG / JPG / WEBP
                </span>
                <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1">
                  <ClipboardPaste className="h-3 w-3 text-[#22C55E]" />
                  CTRL+V 剪貼簿貼上
                </span>
                <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1">
                  <Cpu className="h-3 w-3 text-[#22C55E]" />
                  LOCAL ONNX / WASM
                </span>
              </div>
            </div>
          ) : (
            /* Loaded Image & Before/After Comparison Stage */
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`wb-card flex flex-col overflow-hidden rounded-lg ${
                isDraggingFile ? "border-[#22C55E]" : ""
              }`}
            >
              {/* Stage Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2 font-mono text-xs">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
                  <span
                    className="truncate text-[var(--text-primary)]"
                    title={source.name}
                  >
                    {source.name}
                  </span>
                  <span className="hidden text-[var(--text-muted)] sm:inline">
                    //
                  </span>
                  <span className="shrink-0 text-[var(--text-secondary)]">
                    {source.width}×{source.height}
                  </span>
                  <span className="shrink-0 text-[var(--text-muted)]">
                    ({formatBytes(source.size)})
                  </span>
                </div>

                {result && (
                  <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                    <button
                      type="button"
                      onClick={() => setViewMode("compare")}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors ${
                        viewMode === "compare"
                          ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Columns2 className="h-3 w-3" />
                      對比模式
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("result")}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors ${
                        viewMode === "result"
                          ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      僅看結果
                    </button>
                  </div>
                )}
              </div>

              {/* Viewport Canvas */}
              <div className="relative flex min-h-[380px] items-center justify-center bg-[var(--bg-input)] p-4 sm:min-h-[460px]">
                {result ? (
                  /* Result Ready: Compare Slider or Pure Result */
                  <div
                    ref={stageRef}
                    onPointerDown={handleSliderPointerDown}
                    onPointerMove={handleSliderPointerMove}
                    onPointerUp={handleSliderPointerUp}
                    onPointerCancel={handleSliderPointerUp}
                    onKeyDown={handleSliderKeyDown}
                    tabIndex={viewMode === "compare" ? 0 : -1}
                    role={viewMode === "compare" ? "slider" : undefined}
                    aria-label="原圖與去背結果對比拉桿"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(sliderPos)}
                    className={`relative inline-block max-h-[540px] max-w-full overflow-hidden rounded border border-[var(--border-subtle)] select-none focus:outline-none focus:ring-1 focus:ring-[#22C55E] ${
                      viewMode === "compare"
                        ? "cursor-ew-resize touch-none"
                        : ""
                    }`}
                    style={previewBackdropStyle}
                  >
                    {/* Base Layer: AFTER (Cutout Result) */}
                    <img
                      src={result.url}
                      alt="去背結果"
                      draggable={false}
                      className="block max-h-[540px] w-auto max-w-full object-contain"
                    />

                    {/* Top Layer: BEFORE (Original Image, clipped to left of slider) */}
                    {viewMode === "compare" && (
                      <>
                        <img
                          src={source.url}
                          alt="原始圖片"
                          draggable={false}
                          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                          style={{
                            clipPath: `inset(0 ${100 - sliderPos}% 0 0)`,
                          }}
                        />

                        {/* Divider Line & Draggable Handle */}
                        <div
                          className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-[#22C55E]"
                          style={{ left: `${sliderPos}%` }}
                        >
                          <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#22C55E] bg-[#09090B] text-[#22C55E]">
                            <MoveHorizontal className="h-4 w-4" />
                          </div>
                        </div>

                        {/* Corner Labels */}
                        <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded border border-[var(--border-subtle)] bg-[#09090B]/85 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#FAFAFA]">
                          [BEFORE]
                        </span>
                        <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 rounded border border-[#22C55E]/50 bg-[#09090B]/85 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#22C55E]">
                          [AFTER]
                        </span>
                      </>
                    )}

                    {viewMode === "result" && (
                      <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 rounded border border-[#22C55E]/50 bg-[#09090B]/85 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#22C55E]">
                        [AFTER // {activeBgHexLabel}]
                      </span>
                    )}
                  </div>
                ) : (
                  /* Source Preview Before Inference */
                  <div className="relative inline-block max-h-[540px] max-w-full overflow-hidden rounded border border-[var(--border-subtle)] bg-[#09090B]">
                    <img
                      src={source.url}
                      alt="原始圖片預覽"
                      draggable={false}
                      className={`block max-h-[540px] w-auto max-w-full object-contain transition-opacity ${
                        isBusy ? "opacity-40" : "opacity-100"
                      }`}
                    />
                    <span className="pointer-events-none absolute top-2.5 left-2.5 rounded border border-[var(--border-subtle)] bg-[#09090B]/85 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#FAFAFA]">
                      [SOURCE]
                    </span>

                    {isBusy && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#09090B]/60 p-4 text-center">
                        <Loader2 className="h-7 w-7 animate-spin text-[#22C55E]" />
                        <div className="mt-3 font-mono text-xs font-medium text-[#FAFAFA]">
                          [{status}] {progress}%
                        </div>
                        {progressKey && (
                          <div className="mt-1 max-w-xs truncate font-mono text-[11px] text-[#A1A1AA]">
                            {progressKey}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Slider Precision Control Bar (Compare Mode Only) */}
              {result && viewMode === "compare" && (
                <div className="flex items-center gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    BEFORE
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={0.5}
                    value={sliderPos}
                    onChange={(e) => setSliderPos(Number(e.target.value))}
                    aria-label="調整左右對比位置"
                    className="h-1.5 flex-1 cursor-pointer appearance-none rounded-sm bg-[var(--border-subtle)] accent-[#22C55E]"
                  />
                  <span className="font-mono text-[11px] text-[#22C55E]">
                    AFTER
                  </span>
                  <span className="w-12 text-right font-mono text-[11px] text-[var(--text-secondary)]">
                    {Math.round(sliderPos)}%
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Background Preview Switcher (Visible when result is ready) */}
          {result && (
            <div className="wb-card rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-primary)]">
                  <Palette className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span>// BACKGROUND_PREVIEW</span>
                </div>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  ACTIVE: {activeBgHexLabel}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {BG_PRESETS.map((preset) => {
                  const isActive = bgPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setBgPreset(preset.id)}
                      className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 font-mono text-xs transition-colors ${
                        isActive
                          ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-sm border border-[var(--border-hover)]"
                        style={
                          preset.id === "checker"
                            ? {
                                backgroundImage: CHECKERBOARD_DATA_URI,
                                backgroundSize: "8px 8px",
                              }
                            : { backgroundColor: preset.hex }
                        }
                      />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}

                {/* Custom Color Swatch */}
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 font-mono text-xs transition-colors ${
                    bgPreset === "custom"
                      ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                  }`}
                >
                  <input
                    type="color"
                    value={customColor}
                    onChange={(e) => {
                      setCustomColor(e.target.value);
                      setBgPreset("custom");
                    }}
                    className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                    aria-label="選擇自訂背景顏色"
                  />
                  <span>自訂 {customColor.toUpperCase()}</span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Model Config, Terminal Status & Export */}
        <div className="flex flex-col gap-5 lg:col-span-4">
          {/* Action & Model Selection Card */}
          <div className="wb-card rounded-lg p-4">
            <div className="flex items-center justify-between font-mono text-xs text-[var(--text-primary)]">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-[#22C55E]" />
                <span>// MODEL_CONFIG</span>
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">
                ONNX_RUNTIME
              </span>
            </div>

            <div className="mt-3 space-y-2">
              {MODEL_OPTIONS.map((opt) => {
                const selected = model === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => setModel(opt.id)}
                    className={`w-full rounded-md border p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      selected
                        ? "border-[#22C55E] bg-[var(--bg-elevated)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-xs">
                      <span
                        className={
                          selected
                            ? "font-semibold text-[#22C55E]"
                            : "text-[var(--text-primary)]"
                        }
                      >
                        {opt.label}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {opt.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                      {opt.detail}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Primary Execute / Re-run Button */}
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                disabled={!source || isBusy}
                onClick={() => void runRemoval()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#22C55E] px-4 py-2.5 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>執行中 ({progress}%)...</span>
                  </>
                ) : result ? (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    <span>以 {model.toUpperCase()} 重新去背</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    <span>開始本地 AI 去背</span>
                  </>
                )}
              </button>

              {result && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#22C55E] bg-[var(--bg-elevated)] px-4 py-2.5 font-mono text-xs font-semibold text-[#22C55E] transition-colors hover:bg-[#22C55E]/10"
                >
                  <Download className="h-4 w-4" />
                  <span>下載透明 PNG (_nobg.png)</span>
                </button>
              )}
            </div>

            {/* First-use CDN Cache Notice */}
            <div className="mt-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              <span className="font-mono text-[#22C55E]">NOTE // </span>
              首次使用需從 CDN 下載 ONNX 模型至瀏覽器快取，後續將直接離線執行。
            </div>
          </div>

          {/* Terminal Progress & Live Log Panel */}
          <div className="wb-card flex flex-col rounded-lg p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-primary)]">
                <Terminal className="h-3.5 w-3.5 text-[#22C55E]" />
                <span>// PIPELINE_STATUS</span>
              </div>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${statusBadgeColor}`}
              >
                [{status}]
              </span>
            </div>

            {/* Pipeline Step Indicators */}
            <div className="mt-3 grid grid-cols-4 gap-1 font-mono text-[10px]">
              {(
                ["IDLE", "LOADING_MODEL", "PROCESSING", "DONE"] as const
              ).map((step, index) => {
                const orderMap: Record<ProcessStatus, number> = {
                  IDLE: 0,
                  LOADING_MODEL: 1,
                  PROCESSING: 2,
                  DONE: 3,
                  ERROR: -1,
                };
                const currentStep = orderMap[status];
                const isReached = currentStep >= index && status !== "ERROR";
                const isActive = status === step;
                const shortLabel =
                  step === "LOADING_MODEL"
                    ? "MODEL"
                    : step === "PROCESSING"
                      ? "INFER"
                      : step;
                return (
                  <div
                    key={step}
                    className={`rounded border px-1.5 py-1 text-center ${
                      isActive
                        ? "border-[#22C55E] bg-[#22C55E]/10 text-[#22C55E]"
                        : isReached
                          ? "border-[var(--border-hover)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)]"
                    }`}
                  >
                    {shortLabel}
                  </div>
                );
              })}
            </div>

            {/* Solid Progress Bar */}
            <div className="mt-3">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="truncate text-[var(--text-secondary)]">
                  {progressKey || "awaiting_command"}
                </span>
                <span className="shrink-0 font-semibold text-[#22C55E]">
                  {progress}%
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-input)]">
                <div
                  className="h-full bg-[#22C55E] transition-[width] duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {/* Error Alert with Retry */}
            {status === "ERROR" && errorMessage && (
              <div className="mt-3 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 p-3">
                <div className="flex items-start gap-2 text-xs text-[#FCA5A5]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                  <div className="min-w-0 flex-1">
                    <div className="font-mono font-semibold text-[#EF4444]">
                      [ERROR] 處理失敗
                    </div>
                    <p className="mt-1 break-words text-[11px] leading-relaxed">
                      {errorMessage}
                    </p>
                  </div>
                </div>
                {source && (
                  <button
                    type="button"
                    onClick={() => void runRemoval()}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded border border-[#EF4444]/50 bg-[#09090B] px-2.5 py-1 font-mono text-[11px] text-[#FCA5A5] transition-colors hover:border-[#EF4444]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    重試去背
                  </button>
                )}
              </div>
            )}

            {/* Output Metrics when DONE */}
            {result && source && (
              <div className="mt-3 rounded border border-[#22C55E]/30 bg-[var(--bg-input)] p-3 font-mono text-[11px]">
                <div className="flex items-center gap-1.5 text-[#22C55E]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>OUTPUT_READY // TRANSPARENT_PNG</span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[var(--text-secondary)]">
                  <div>
                    <span className="text-[var(--text-muted)]">SIZE: </span>
                    <span className="text-[var(--text-primary)]">
                      {formatBytes(result.size)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">TIME: </span>
                    <span className="text-[var(--text-primary)]">
                      {formatDuration(result.elapsedMs)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">RES: </span>
                    <span className="text-[var(--text-primary)]">
                      {source.width}×{source.height}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">MODEL: </span>
                    <span className="text-[var(--text-primary)]">
                      {result.model}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Live Terminal Log Feed */}
            <div className="mt-3 rounded border border-[var(--border-subtle)] bg-[#09090B] p-2.5 font-mono text-[11px]">
              <div className="mb-1.5 flex items-center justify-between border-b border-[#27272A] pb-1 text-[10px] text-[#71717A]">
                <span>STDOUT // LOCAL_LOG</span>
                <span>{logs.length} LINES</span>
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto leading-relaxed">
                {logs.length === 0 ? (
                  <div className="text-[#71717A]">
                    <span className="text-[#22C55E]">&gt;</span> ready_for_input
                    <span className="animate-terminal-cursor ml-1 inline-block h-3 w-1.5 bg-[#22C55E] align-middle" />
                  </div>
                ) : (
                  logs.map((entry) => (
                    <div key={entry.id} className="break-all text-[#A1A1AA]">
                      <span className="text-[#71717A]">[{entry.time}]</span>{" "}
                      <span
                        className={
                          entry.tag === "ERR"
                            ? "text-[#EF4444]"
                            : entry.tag === "DONE"
                              ? "text-[#22C55E]"
                              : "text-[#FAFAFA]"
                        }
                      >
                        [{entry.tag}]
                      </span>{" "}
                      <span>{entry.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}
