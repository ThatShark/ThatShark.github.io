/* eslint-disable @next/next/no-img-element */
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Download,
  FileCode,
  FileImage,
  FolderDown,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Sliders,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

type ActiveMode = "convert" | "html";
type OutputFormat = "jpg" | "png" | "webp";
type HtmlExportFormat = "png" | "jpg";
type PixelRatioOption = 1 | 2 | 3;
type QueueStatus = "QUEUED" | "CONVERTING" | "DONE" | "ERROR";
type CodeEditorTab = "html" | "css";

interface QueueItem {
  id: string;
  file: File;
  name: string;
  sourceFormat: string;
  originalSize: number;
  previewUrl: string | null;
  status: QueueStatus;
  errorMessage?: string;
  outputBlob?: Blob;
  outputUrl?: string;
  outputSize?: number;
  outputFormat?: OutputFormat;
  dimensions?: { width: number; height: number };
}

interface HtmlTemplate {
  id: string;
  label: string;
  tag: string;
  width: number;
  padding: number;
  bgColor: string;
  html: string;
  css: string;
}

interface HtmlExportTelemetry {
  elapsedMs: number;
  width: number;
  height: number;
  fileSize: number;
  format: HtmlExportFormat;
  pixelRatio: PixelRatioOption;
}

const PREVIEW_SCOPE_CLASS = "shark-html-preview-scope";

const NATIVE_PREVIEW_FORMATS = new Set([
  "PNG",
  "JPG",
  "JPEG",
  "WEBP",
  "GIF",
  "SVG",
]);

const HTML_TEMPLATES: HtmlTemplate[] = [
  {
    id: "terminal-card",
    label: "終端機卡片",
    tag: "TPL_01",
    width: 800,
    padding: 32,
    bgColor: "#09090B",
    html: `<div class="term-window">
  <div class="term-bar">
    <div class="term-dots">
      <span class="dot dot-red"></span>
      <span class="dot dot-amber"></span>
      <span class="dot dot-green"></span>
    </div>
    <span class="term-title">shark-hub // deploy-check.sh</span>
    <span class="term-badge">EXIT 0</span>
  </div>
  <div class="term-body">
    <div class="line"><span class="prompt">$</span> pnpm run build --turbo</div>
    <div class="line muted">  Compiling 24 client modules in local runtime...</div>
    <div class="line ok">[OK] Static bundle verified (0 errors, 0 warnings)</div>
    <div class="line ok">[OK] Edge latency: 14.2ms | Memory peak: 82.4MB</div>
    <div class="line"><span class="prompt">$</span> echo "READY_FOR_PRODUCTION"</div>
    <div class="line highlight">READY_FOR_PRODUCTION</div>
  </div>
</div>`,
    css: `.term-window {
  background: #111113;
  border: 1px solid #27272a;
  border-radius: 10px;
  overflow: hidden;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: #fafafa;
}
.term-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: #18181b;
  border-bottom: 1px solid #27272a;
}
.term-dots {
  display: flex;
  gap: 6px;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
}
.dot-red { background: #ef4444; }
.dot-amber { background: #f59e0b; }
.dot-green { background: #22c55e; }
.term-title {
  font-size: 12px;
  color: #a1a1aa;
}
.term-badge {
  font-size: 11px;
  color: #22c55e;
  border: 1px solid #22c55e;
  padding: 2px 8px;
  border-radius: 4px;
}
.term-body {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
  line-height: 1.6;
}
.prompt {
  color: #22c55e;
  margin-right: 8px;
  font-weight: 700;
}
.muted { color: #71717a; }
.ok { color: #86efac; }
.highlight {
  color: #fafafa;
  font-weight: 700;
  letter-spacing: 0.06em;
}`,
  },
  {
    id: "metric-card",
    label: "指標數據卡",
    tag: "TPL_02",
    width: 800,
    padding: 32,
    bgColor: "#09090B",
    html: `<div class="kpi-shell">
  <div class="kpi-header">
    <div>
      <div class="kpi-eyebrow">SYS_TELEMETRY // Q4_SUMMARY</div>
      <h2 class="kpi-title">Local Processing Engine</h2>
    </div>
    <div class="kpi-pill">ONLINE</div>
  </div>
  <div class="kpi-grid">
    <div class="kpi-box">
      <div class="kpi-label">THROUGHPUT</div>
      <div class="kpi-value">1,420 <span class="kpi-unit">ops/s</span></div>
      <div class="kpi-delta">+18.4% vs baseline</div>
    </div>
    <div class="kpi-box">
      <div class="kpi-label">P99 LATENCY</div>
      <div class="kpi-value">11.8 <span class="kpi-unit">ms</span></div>
      <div class="kpi-delta">-4.2ms optimized</div>
    </div>
    <div class="kpi-box">
      <div class="kpi-label">NETWORK UPLOAD</div>
      <div class="kpi-value">0.0 <span class="kpi-unit">KB</span></div>
      <div class="kpi-delta">100% browser local</div>
    </div>
  </div>
</div>`,
    css: `.kpi-shell {
  background: #111113;
  border: 1px solid #27272a;
  border-radius: 10px;
  padding: 24px;
  color: #fafafa;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
}
.kpi-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding-bottom: 18px;
  border-bottom: 1px solid #27272a;
}
.kpi-eyebrow {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: #71717a;
  letter-spacing: 0.08em;
}
.kpi-title {
  margin: 6px 0 0;
  font-size: 20px;
  font-weight: 700;
}
.kpi-pill {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  font-weight: 700;
  color: #052e16;
  background: #22c55e;
  padding: 4px 10px;
  border-radius: 4px;
}
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  margin-top: 18px;
}
.kpi-box {
  background: #0c0c0e;
  border: 1px solid #27272a;
  border-radius: 8px;
  padding: 16px;
}
.kpi-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  color: #71717a;
  letter-spacing: 0.08em;
}
.kpi-value {
  margin-top: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 24px;
  font-weight: 700;
  color: #fafafa;
}
.kpi-unit {
  font-size: 12px;
  font-weight: 500;
  color: #a1a1aa;
}
.kpi-delta {
  margin-top: 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: #22c55e;
}`,
  },
  {
    id: "code-badge",
    label: "程式碼名片",
    tag: "TPL_03",
    width: 600,
    padding: 32,
    bgColor: "#09090B",
    html: `<div class="dev-card">
  <div class="dev-top">
    <div class="dev-avatar">SH</div>
    <div>
      <div class="dev-name">SHARK_HUB // ENGINEER</div>
      <div class="dev-role">Full-Stack Systems &amp; Browser Tooling</div>
    </div>
  </div>
  <pre class="dev-code"><code>const profile = {
  runtime: "CLIENT_ONLY",
  stack: ["TypeScript", "Next.js", "Canvas2D"],
  zeroUpload: true,
};</code></pre>
  <div class="dev-footer">
    <span>BUILD_VER: 2.4.0</span>
    <span class="dev-status">STATUS: ACTIVE</span>
  </div>
</div>`,
    css: `.dev-card {
  background: #111113;
  border: 1px solid #27272a;
  border-radius: 10px;
  padding: 22px;
  color: #fafafa;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
}
.dev-top {
  display: flex;
  align-items: center;
  gap: 14px;
}
.dev-avatar {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: #18181b;
  border: 1px solid #22c55e;
  color: #22c55e;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
  font-size: 14px;
}
.dev-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 14px;
  font-weight: 700;
}
.dev-role {
  font-size: 12px;
  color: #a1a1aa;
  margin-top: 2px;
}
.dev-code {
  margin: 18px 0 0;
  padding: 14px 16px;
  background: #0c0c0e;
  border: 1px solid #27272a;
  border-radius: 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.65;
  color: #e4e4e7;
  overflow: hidden;
}
.dev-footer {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid #27272a;
  display: flex;
  justify-content: space-between;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: #71717a;
}
.dev-status {
  color: #22c55e;
}`,
  },
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const value = bytes / Math.pow(1024, exponent);
  return `${value >= 100 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`;
}

function detectSourceFormat(file: File): string {
  const extMatch = file.name.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : "";
  if (ext === "heic" || ext === "heif") return ext.toUpperCase();
  if (ext === "psd") return "PSD";
  if (ext === "tif" || ext === "tiff") return "TIFF";
  if (ext === "svg") return "SVG";
  if (ext === "png") return "PNG";
  if (ext === "jpg" || ext === "jpeg") return "JPG";
  if (ext === "webp") return "WEBP";
  if (ext === "gif") return "GIF";

  const mime = file.type.toLowerCase();
  if (mime.includes("heic")) return "HEIC";
  if (mime.includes("heif")) return "HEIF";
  if (mime.includes("photoshop") || mime.includes("psd")) return "PSD";
  if (mime.includes("tiff")) return "TIFF";
  if (mime.includes("svg")) return "SVG";
  if (mime.includes("png")) return "PNG";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "JPG";
  if (mime.includes("webp")) return "WEBP";
  if (mime.includes("gif")) return "GIF";
  return ext ? ext.toUpperCase() : "IMG";
}

function getBaseFilename(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function loadImageElementFromBlob(blob: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("無法解碼此圖片檔案"));
      el.src = url;
    });
    const width = img.naturalWidth || img.width || 1024;
    const height = img.naturalHeight || img.height || 1024;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援 Canvas 2D Context");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeStandardBlobToCanvas(
  blob: Blob,
  isSvg: boolean
): Promise<HTMLCanvasElement> {
  if (!isSvg && typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("瀏覽器不支援 Canvas 2D Context");
        ctx.drawImage(bitmap, 0, 0);
        return canvas;
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to HTMLImageElement decoding
    }
  }
  return loadImageElementFromBlob(blob);
}

async function decodeFileToCanvas(
  file: File,
  sourceFormat: string
): Promise<HTMLCanvasElement> {
  if (sourceFormat === "HEIC" || sourceFormat === "HEIF") {
    const mod = await import("heic2any");
    const heic2any = mod.default;
    const converted = await heic2any({
      blob: file,
      toType: "image/png",
    });
    const pngBlob = Array.isArray(converted) ? converted[0] : converted;
    if (!pngBlob) {
      throw new Error("HEIC 轉換失敗：未產生有效影像資料");
    }
    return decodeStandardBlobToCanvas(pngBlob, false);
  }

  if (sourceFormat === "PSD") {
    const { readPsd } = await import("ag-psd");
    const buffer = await file.arrayBuffer();
    const psd = readPsd(buffer, {
      skipLayerImageData: true,
      skipThumbnail: true,
    });
    if (!psd.canvas) {
      throw new Error(
        "此 PSD 未包含相容合成預覽（請於 Photoshop 啟用「最大化相容性」後儲存）"
      );
    }
    const canvas = document.createElement("canvas");
    canvas.width = psd.canvas.width;
    canvas.height = psd.canvas.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援 Canvas 2D Context");
    ctx.drawImage(psd.canvas, 0, 0);
    return canvas;
  }

  if (sourceFormat === "TIFF") {
    const utifMod = await import("utif");
    const UTIF = utifMod.default ?? utifMod;
    const buffer = await file.arrayBuffer();
    const ifds = UTIF.decode(buffer);
    if (!ifds || ifds.length === 0) {
      throw new Error("無效的 TIFF 檔案結構");
    }
    const firstIfd = ifds[0];
    UTIF.decodeImage(buffer, firstIfd);
    const rgba = UTIF.toRGBA8(firstIfd);
    const width = firstIfd.width;
    const height = firstIfd.height;
    if (!width || !height) {
      throw new Error("TIFF 影像尺寸無效");
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援 Canvas 2D Context");
    const imageData = ctx.createImageData(width, height);
    imageData.data.set(rgba);
    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  return decodeStandardBlobToCanvas(file, sourceFormat === "SVG");
}

async function encodeCanvasToBlob(
  sourceCanvas: HTMLCanvasElement,
  format: OutputFormat,
  qualityPercent: number,
  jpgBgColor: string
): Promise<Blob> {
  const outCanvas = document.createElement("canvas");
  outCanvas.width = sourceCanvas.width;
  outCanvas.height = sourceCanvas.height;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) throw new Error("瀏覽器不支援 Canvas 2D Context");

  if (format === "jpg") {
    ctx.fillStyle = jpgBgColor || "#FFFFFF";
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  }
  ctx.drawImage(sourceCanvas, 0, 0);

  const mimeType =
    format === "jpg"
      ? "image/jpeg"
      : format === "webp"
        ? "image/webp"
        : "image/png";
  const quality =
    format === "png"
      ? undefined
      : Math.min(1, Math.max(0.1, qualityPercent / 100));

  return new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`無法編碼為 ${format.toUpperCase()} 格式`));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

function triggerDownload(url: string, filename: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Scope CSS rules under `.shark-html-preview-scope` so user CSS
 * only affects the preview container and never leaks to the host page.
 */
function scopeCssRules(rawCss: string, scopeSelector: string): string {
  const cleaned = rawCss.replace(/\/\*[\s\S]*?\*\//g, "");
  return cleaned.replace(
    /(^|}|;)\s*([^{};@][^{}]*)\{/g,
    (_match, prefix: string, selectorGroup: string) => {
      const trimmed = selectorGroup.trim();
      if (!trimmed) return `${prefix}{`;
      const scopedSelectors = trimmed
        .split(",")
        .map((sel) => {
          const s = sel.trim();
          if (!s) return "";
          if (s === "body" || s === "html" || s === ":root") {
            return scopeSelector;
          }
          if (s.startsWith(scopeSelector)) return s;
          return `${scopeSelector} ${s}`;
        })
        .filter(Boolean)
        .join(", ");
      return `${prefix} ${scopedSelectors} {`;
    }
  );
}

function extractInlineStylesAndSanitizeHtml(rawHtml: string): {
  sanitizedHtml: string;
  extractedCss: string;
} {
  let extractedCss = "";
  const withoutScripts = rawHtml.replace(
    /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
    ""
  );
  const sanitizedHtml = withoutScripts.replace(
    /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
    (_match, cssContent: string) => {
      extractedCss += `\n${cssContent}`;
      return "";
    }
  );
  return { sanitizedHtml, extractedCss };
}

export function ImageConverter() {
  const [activeMode, setActiveMode] = useState<ActiveMode>("convert");

  // =========================================================================
  // Mode A: Batch Image Format Converter
  // =========================================================================
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("jpg");
  const [quality, setQuality] = useState<number>(90);
  const [jpgBgColor, setJpgBgColor] = useState<string>("#FFFFFF");
  const [isBatchConverting, setIsBatchConverting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeUrlsRef = useRef<Set<string>>(new Set());

  const trackUrl = useCallback((url: string) => {
    activeUrlsRef.current.add(url);
    return url;
  }, []);

  const revokeTrackedUrl = useCallback((url?: string | null) => {
    if (!url) return;
    if (activeUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      activeUrlsRef.current.delete(url);
    }
  }, []);

  useEffect(() => {
    const urlSet = activeUrlsRef.current;
    return () => {
      urlSet.forEach((u) => URL.revokeObjectURL(u));
      urlSet.clear();
    };
  }, []);

  const addFilesToQueue = useCallback(
    (files: FileList | File[]) => {
      const incoming = Array.from(files);
      if (incoming.length === 0) return;

      const newItems: QueueItem[] = incoming.map((file) => {
        const sourceFormat = detectSourceFormat(file);
        const previewUrl = NATIVE_PREVIEW_FORMATS.has(sourceFormat)
          ? trackUrl(URL.createObjectURL(file))
          : null;
        return {
          id: createId(),
          file,
          name: file.name,
          sourceFormat,
          originalSize: file.size,
          previewUrl,
          status: "QUEUED",
        };
      });

      setQueue((prev) => [...prev, ...newItems]);
    },
    [trackUrl]
  );

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      addFilesToQueue(e.target.files);
      e.target.value = "";
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFilesToQueue(e.dataTransfer.files);
    }
  };

  const handleRemoveItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        revokeTrackedUrl(target.previewUrl);
        revokeTrackedUrl(target.outputUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleClearQueue = () => {
    if (isBatchConverting) return;
    setQueue((prev) => {
      prev.forEach((item) => {
        revokeTrackedUrl(item.previewUrl);
        revokeTrackedUrl(item.outputUrl);
      });
      return [];
    });
  };

  const handleConvertAll = async () => {
    if (queue.length === 0 || isBatchConverting) return;
    setIsBatchConverting(true);

    const snapshot = [...queue];

    for (const item of snapshot) {
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: "CONVERTING", errorMessage: undefined }
            : q
        )
      );

      try {
        const canvas = await decodeFileToCanvas(item.file, item.sourceFormat);
        const blob = await encodeCanvasToBlob(
          canvas,
          outputFormat,
          quality,
          jpgBgColor
        );
        const newOutputUrl = trackUrl(URL.createObjectURL(blob));

        setQueue((prev) =>
          prev.map((q) => {
            if (q.id !== item.id) return q;
            revokeTrackedUrl(q.outputUrl);
            return {
              ...q,
              status: "DONE",
              outputBlob: blob,
              outputUrl: newOutputUrl,
              outputSize: blob.size,
              outputFormat,
              dimensions: { width: canvas.width, height: canvas.height },
              errorMessage: undefined,
            };
          })
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "轉換過程發生未知錯誤";
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? { ...q, status: "ERROR", errorMessage: message }
              : q
          )
        );
      }
    }

    setIsBatchConverting(false);
  };

  const handleDownloadSingle = (item: QueueItem) => {
    if (!item.outputUrl || !item.outputFormat) return;
    const filename = `${getBaseFilename(item.name)}.${item.outputFormat}`;
    triggerDownload(item.outputUrl, filename);
  };

  const handleDownloadAllSequentially = async () => {
    const completed = queue.filter(
      (item) => item.status === "DONE" && item.outputUrl && item.outputFormat
    );
    for (let i = 0; i < completed.length; i += 1) {
      handleDownloadSingle(completed[i]);
      if (i < completed.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
    }
  };

  const queueStats = useMemo(() => {
    let queued = 0;
    let done = 0;
    let error = 0;
    for (const item of queue) {
      if (item.status === "QUEUED") queued += 1;
      else if (item.status === "DONE") done += 1;
      else if (item.status === "ERROR") error += 1;
    }
    return { total: queue.length, queued, done, error };
  }, [queue]);

  // =========================================================================
  // Mode B: HTML/CSS to High-Res Image
  // =========================================================================
  const defaultTemplate = HTML_TEMPLATES[0];
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    defaultTemplate.id
  );
  const [codeTab, setCodeTab] = useState<CodeEditorTab>("html");
  const [htmlCode, setHtmlCode] = useState<string>(defaultTemplate.html);
  const [cssCode, setCssCode] = useState<string>(defaultTemplate.css);
  const [canvasWidth, setCanvasWidth] = useState<number>(defaultTemplate.width);
  const [canvasPadding, setCanvasPadding] = useState<number>(
    defaultTemplate.padding
  );
  const [canvasBg, setCanvasBg] = useState<string>(defaultTemplate.bgColor);
  const [htmlExportFormat, setHtmlExportFormat] =
    useState<HtmlExportFormat>("png");
  const [htmlJpgQuality, setHtmlJpgQuality] = useState<number>(92);
  const [pixelRatio, setPixelRatio] = useState<PixelRatioOption>(2);
  const [isExportingHtml, setIsExportingHtml] = useState(false);
  const [htmlExportError, setHtmlExportError] = useState<string | null>(null);
  const [exportTelemetry, setExportTelemetry] =
    useState<HtmlExportTelemetry | null>(null);

  const previewTargetRef = useRef<HTMLDivElement | null>(null);

  const handleApplyTemplate = (tpl: HtmlTemplate) => {
    setSelectedTemplateId(tpl.id);
    setHtmlCode(tpl.html);
    setCssCode(tpl.css);
    setCanvasWidth(tpl.width);
    setCanvasPadding(tpl.padding);
    setCanvasBg(tpl.bgColor);
    setHtmlExportError(null);
  };

  const handleEditorKeyDown = (
    e: KeyboardEvent<HTMLTextAreaElement>,
    value: string,
    setter: (next: string) => void
  ) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const nextValue = `${value.slice(0, start)}  ${value.slice(end)}`;
      setter(nextValue);
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    }
  };

  const { sanitizedHtml, scopedCss } = useMemo(() => {
    const parsed = extractInlineStylesAndSanitizeHtml(htmlCode);
    const combinedCss = `${cssCode}\n${parsed.extractedCss}`;
    return {
      sanitizedHtml: parsed.sanitizedHtml,
      scopedCss: scopeCssRules(combinedCss, `.${PREVIEW_SCOPE_CLASS}`),
    };
  }, [htmlCode, cssCode]);

  const handleExportHtmlImage = async () => {
    const node = previewTargetRef.current;
    if (!node || isExportingHtml) return;

    setIsExportingHtml(true);
    setHtmlExportError(null);
    const startTime = performance.now();

    try {
      const { toPng, toJpeg } = await import("html-to-image");
      const rect = node.getBoundingClientRect();
      const effectiveBg =
        htmlExportFormat === "jpg"
          ? canvasBg === "transparent"
            ? "#09090B"
            : canvasBg
          : canvasBg === "transparent"
            ? undefined
            : canvasBg;

      const options = {
        pixelRatio,
        cacheBust: true,
        backgroundColor: effectiveBg,
        quality:
          htmlExportFormat === "jpg"
            ? Math.min(1, Math.max(0.1, htmlJpgQuality / 100))
            : 1,
      };

      const dataUrl =
        htmlExportFormat === "jpg"
          ? await toJpeg(node, options)
          : await toPng(node, options);

      const elapsedMs = Math.max(1, Math.round(performance.now() - startTime));
      const exportW = Math.round(rect.width * pixelRatio);
      const exportH = Math.round(rect.height * pixelRatio);
      const fileSize = estimateDataUrlBytes(dataUrl);

      setExportTelemetry({
        elapsedMs,
        width: exportW,
        height: exportH,
        fileSize,
        format: htmlExportFormat,
        pixelRatio,
      });

      const timestamp = new Date()
        .toISOString()
        .replace(/[-:T]/g, "")
        .slice(0, 14);
      triggerDownload(
        dataUrl,
        `shark-render-${timestamp}-${pixelRatio}x.${htmlExportFormat}`
      );
    } catch (err) {
      setHtmlExportError(
        err instanceof Error ? err.message : "渲染匯出失敗，請檢查 HTML/CSS 語法"
      );
    } finally {
      setIsExportingHtml(false);
    }
  };

  // =========================================================================
  // Header Mode Switcher
  // =========================================================================
  const modeSwitcher = (
    <div
      role="tablist"
      aria-label="圖片格式轉換模式"
      className="inline-flex flex-wrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeMode === "convert"}
        onClick={() => setActiveMode("convert")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
          activeMode === "convert"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Layers className="h-3.5 w-3.5" />
        <span>[MODE_A // FORMAT_CONVERT]</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeMode === "html"}
        onClick={() => setActiveMode("html")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
          activeMode === "html"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Code2 className="h-3.5 w-3.5" />
        <span>[MODE_B // HTML_TO_IMAGE]</span>
      </button>
    </div>
  );

  return (
    <ToolShell
      code="MOD_06"
      category="IMAGE_TOOLS"
      title="圖片格式轉換"
      description="多格式批次圖片互轉（支援 HEIC / PSD / TIF / SVG / PNG / JPG / WEBP）與 HTML/CSS 程式碼高解析度渲染轉圖。"
      status="READY"
      headerRight={modeSwitcher}
    >
      {activeMode === "convert" ? (
        <div className="flex flex-col gap-5">
          {/* Top Bento Grid: Dropzone + Output Settings */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Dropzone */}
            <div className="wb-card rounded-lg p-5 lg:col-span-7 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between">
                <div className="font-mono text-xs text-[var(--text-muted)]">
                  // INPUT_DROPZONE
                </div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                  HEIC / PSD / TIF / SVG / PNG / JPG / WEBP / GIF
                </div>
              </div>

              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`flex min-h-[190px] flex-col items-center justify-center rounded-md border border-dashed p-6 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? "border-[#22C55E] bg-[var(--bg-elevated)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
                }`}
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[#22C55E]">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
                  拖曳多個圖片檔案至此，或點擊選擇檔案
                </p>
                <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
                  支援批次佇列轉換 · 100% 本地瀏覽器解碼，不上傳伺服器
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".heic,.heif,.psd,.tif,.tiff,.svg,.png,.jpg,.jpeg,.webp,.gif,image/*"
                  onChange={handleFileInputChange}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-4 gap-2 border-t border-[var(--border-subtle)] pt-3 font-mono text-xs">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    TOTAL
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                    {queueStats.total}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    QUEUED
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-[var(--text-secondary)]">
                    {queueStats.queued}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    DONE
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-[#22C55E]">
                    {queueStats.done}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    ERROR
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-red-400">
                    {queueStats.error}
                  </div>
                </div>
              </div>
            </div>

            {/* Output Settings */}
            <div className="wb-card rounded-lg p-5 lg:col-span-5 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-muted)]">
                  <Sliders className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span>// OUTPUT_CONFIG</span>
                </div>

                {/* Target Format */}
                <div>
                  <label className="block font-mono text-[11px] text-[var(--text-secondary)]">
                    TARGET_FORMAT
                  </label>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(["jpg", "png", "webp"] as OutputFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setOutputFormat(fmt)}
                        className={`rounded-md border px-3 py-2 font-mono text-xs uppercase transition-colors cursor-pointer ${
                          outputFormat === fmt
                            ? "border-[#22C55E] bg-[#22C55E] font-semibold text-[#052E16]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        .{fmt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quality Slider for JPG / WEBP */}
                {(outputFormat === "jpg" || outputFormat === "webp") && (
                  <div>
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-[var(--text-secondary)]">
                        QUALITY
                      </span>
                      <span className="text-[#22C55E]">{quality}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={1}
                      value={quality}
                      onChange={(e) => setQuality(Number(e.target.value))}
                      className="mt-2 w-full accent-[#22C55E] cursor-pointer"
                    />
                    <div className="mt-1 flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                      <span>10% (高壓縮)</span>
                      <span>100% (最高畫質)</span>
                    </div>
                  </div>
                )}

                {/* JPG Background Fill */}
                {outputFormat === "jpg" && (
                  <div>
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-[var(--text-secondary)]">
                        JPG_BG_FILL (透明底填色)
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {jpgBgColor.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {[
                        { label: "純白", color: "#FFFFFF" },
                        { label: "純黑", color: "#000000" },
                        { label: "深灰", color: "#09090B" },
                      ].map((preset) => (
                        <button
                          key={preset.color}
                          type="button"
                          onClick={() => setJpgBgColor(preset.color)}
                          className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                            jpgBgColor.toUpperCase() ===
                            preset.color.toUpperCase()
                              ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                          }`}
                        >
                          <span
                            className="h-3 w-3 rounded-sm border border-[var(--border-hover)]"
                            style={{ backgroundColor: preset.color }}
                          />
                          <span>{preset.label}</span>
                        </button>
                      ))}
                      <label className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-hover)] cursor-pointer">
                        <input
                          type="color"
                          value={jpgBgColor}
                          onChange={(e) => setJpgBgColor(e.target.value)}
                          className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span>自訂</span>
                      </label>
                    </div>
                  </div>
                )}

                {outputFormat === "png" && (
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 font-mono text-xs text-[var(--text-secondary)]">
                    PNG 為無損壓縮格式，將完整保留來源影像的 Alpha 透明通道。
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4">
                <button
                  type="button"
                  disabled={queue.length === 0 || isBatchConverting}
                  onClick={handleConvertAll}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#22C55E] px-4 py-2.5 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  {isBatchConverting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>CONVERTING_BATCH...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>全部開始轉換 ({queue.length})</span>
                    </>
                  )}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={queueStats.done === 0 || isBatchConverting}
                    onClick={handleDownloadAllSequentially}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <FolderDown className="h-3.5 w-3.5 text-[#22C55E]" />
                    <span>逐一下載全部 ({queueStats.done})</span>
                  </button>
                  <button
                    type="button"
                    disabled={queue.length === 0 || isBatchConverting}
                    onClick={handleClearQueue}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-red-500/60 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>全部清空</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Queue List */}
          <div className="wb-card rounded-lg p-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="font-mono text-xs text-[var(--text-muted)]">
                // CONVERSION_QUEUE ({queue.length})
              </div>
              <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                TARGET: .{outputFormat.toUpperCase()}
                {outputFormat !== "png" ? ` · Q${quality}` : ""}
              </div>
            </div>

            {queue.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <FileImage className="h-8 w-8 text-[var(--text-muted)]" />
                <p className="mt-3 font-mono text-xs text-[var(--text-muted)]">
                  [QUEUE_EMPTY] 請先拖曳或選擇圖片檔案加入佇列
                </p>
              </div>
            ) : (
              <div className="mt-3 divide-y divide-[var(--border-subtle)]">
                {queue.map((item) => {
                  const thumbSrc = item.outputUrl ?? item.previewUrl;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {/* Thumbnail */}
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-[var(--border-subtle)] bg-[var(--bg-input)]">
                          {thumbSrc ? (
                            <img
                              src={thumbSrc}
                              alt={item.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="font-mono text-[10px] font-semibold text-[var(--text-muted)]">
                              {item.sourceFormat}
                            </span>
                          )}
                        </div>

                        {/* Metadata */}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-mono text-xs font-medium text-[var(--text-primary)]">
                              {item.name}
                            </span>
                            <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                              {item.sourceFormat}
                            </span>
                            {item.outputFormat && item.status === "DONE" && (
                              <span className="rounded border border-[#22C55E]/40 bg-[#22C55E]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#22C55E]">
                                -&gt; {item.outputFormat.toUpperCase()}
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[var(--text-muted)]">
                            <span>ORIG: {formatBytes(item.originalSize)}</span>
                            {item.outputSize !== undefined && (
                              <span className="text-[var(--text-secondary)]">
                                OUT: {formatBytes(item.outputSize)}
                              </span>
                            )}
                            {item.dimensions && (
                              <span>
                                {item.dimensions.width}x{item.dimensions.height}
                                px
                              </span>
                            )}
                          </div>

                          {item.errorMessage && (
                            <p className="mt-1 font-mono text-[11px] text-red-400">
                              {item.errorMessage}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Status & Controls */}
                      <div className="flex shrink-0 items-center justify-end gap-2">
                        {item.status === "QUEUED" && (
                          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 font-mono text-[10px] text-[var(--text-muted)]">
                            [QUEUED]
                          </span>
                        )}
                        {item.status === "CONVERTING" && (
                          <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 font-mono text-[10px] text-amber-400">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            <span>[CONVERTING]</span>
                          </span>
                        )}
                        {item.status === "DONE" && (
                          <span className="inline-flex items-center gap-1 rounded border border-[#22C55E]/40 bg-[#22C55E]/10 px-2 py-1 font-mono text-[10px] text-[#22C55E]">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>[DONE]</span>
                          </span>
                        )}
                        {item.status === "ERROR" && (
                          <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 font-mono text-[10px] text-red-400">
                            <AlertCircle className="h-3 w-3" />
                            <span>[ERROR]</span>
                          </span>
                        )}

                        {item.status === "DONE" && item.outputUrl && (
                          <button
                            type="button"
                            onClick={() => handleDownloadSingle(item)}
                            className="inline-flex items-center gap-1 rounded border border-[#22C55E]/50 bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[#22C55E] transition-colors hover:bg-[#22C55E] hover:text-[#052E16] cursor-pointer"
                          >
                            <Download className="h-3 w-3" />
                            <span>下載</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBatchConverting}
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={`移除 ${item.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)] transition-colors hover:border-red-500/60 hover:text-red-400 disabled:opacity-40 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* =================================================================
         * Mode B: HTML / CSS to High-Resolution Image
         * ================================================================= */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Column: Templates, Canvas Controls & Code Editor */}
          <div className="wb-card flex flex-col gap-4 rounded-lg p-5 lg:col-span-5">
            {/* Template Selector */}
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  // PRESET_TEMPLATES
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  一鍵套用工程範本
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {HTML_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl)}
                    className={`flex flex-col items-start rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      selectedTemplateId === tpl.id
                        ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                    }`}
                  >
                    <span className="font-mono text-[10px] text-[#22C55E]">
                      {tpl.tag}
                    </span>
                    <span className="mt-0.5 text-xs font-medium">
                      {tpl.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Canvas Geometry Controls */}
            <div className="grid grid-cols-1 gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
              {/* Width */}
              <div>
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-[var(--text-secondary)]">
                    WIDTH (PX)
                  </span>
                  <span className="text-[var(--text-primary)]">
                    {canvasWidth}px
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {[600, 800, 1200].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setCanvasWidth(w)}
                      className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                        canvasWidth === w
                          ? "border-[#22C55E] bg-[#22C55E] font-semibold text-[#052E16]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                      }`}
                    >
                      {w}px
                    </button>
                  ))}
                  <input
                    type="number"
                    min={240}
                    max={1920}
                    step={10}
                    value={canvasWidth}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val)) {
                        setCanvasWidth(Math.min(1920, Math.max(240, val)));
                      }
                    }}
                    aria-label="自訂畫布寬度"
                    className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] focus:border-[#22C55E] focus:outline-none"
                  />
                </div>
              </div>

              {/* Padding & Background */}
              <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] pt-3">
                <div>
                  <span className="block font-mono text-[11px] text-[var(--text-secondary)]">
                    PADDING
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[0, 16, 32, 48].map((pad) => (
                      <button
                        key={pad}
                        type="button"
                        onClick={() => setCanvasPadding(pad)}
                        className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                          canvasPadding === pad
                            ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[#22C55E]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                        }`}
                      >
                        {pad}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block font-mono text-[11px] text-[var(--text-secondary)]">
                    CANVAS_BG
                  </span>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {[
                      { label: "深黑", val: "#09090B" },
                      { label: "純白", val: "#FFFFFF" },
                      { label: "透明", val: "transparent" },
                    ].map((bg) => (
                      <button
                        key={bg.val}
                        type="button"
                        onClick={() => setCanvasBg(bg.val)}
                        className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                          canvasBg === bg.val
                            ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[#22C55E]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                        }`}
                      >
                        {bg.label}
                      </button>
                    ))}
                    <label
                      title="自訂背景色"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] cursor-pointer"
                    >
                      <input
                        type="color"
                        value={
                          canvasBg === "transparent" ? "#09090B" : canvasBg
                        }
                        onChange={(e) => setCanvasBg(e.target.value)}
                        className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* Code Editor Tabs (HTML / CSS) */}
            <div className="flex flex-1 flex-col">
              <div className="flex items-center justify-between">
                <div className="inline-flex rounded-t-md border border-b-0 border-[var(--border-subtle)] bg-[var(--bg-input)] p-1">
                  <button
                    type="button"
                    onClick={() => setCodeTab("html")}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                      codeTab === "html"
                        ? "bg-[var(--bg-elevated)] font-semibold text-[#22C55E]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <FileCode className="h-3.5 w-3.5" />
                    <span>HTML</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeTab("css")}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                      codeTab === "css"
                        ? "bg-[var(--bg-elevated)] font-semibold text-[#22C55E]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>CSS (Scoped)</span>
                  </button>
                </div>

                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  Tab = 2 spaces
                </span>
              </div>

              {codeTab === "html" ? (
                <textarea
                  value={htmlCode}
                  onChange={(e) => setHtmlCode(e.target.value)}
                  onKeyDown={(e) => handleEditorKeyDown(e, htmlCode, setHtmlCode)}
                  spellCheck={false}
                  rows={14}
                  placeholder="輸入 HTML 結構（亦可內嵌 <style> 標籤）..."
                  className="w-full flex-1 resize-y rounded-b-md rounded-tr-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] focus:border-[#22C55E] focus:outline-none"
                />
              ) : (
                <textarea
                  value={cssCode}
                  onChange={(e) => setCssCode(e.target.value)}
                  onKeyDown={(e) => handleEditorKeyDown(e, cssCode, setCssCode)}
                  spellCheck={false}
                  rows={14}
                  placeholder="輸入 CSS 樣式（自動隔離於預覽容器，不汙染外部頁面）..."
                  className="w-full flex-1 resize-y rounded-b-md rounded-tr-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] focus:border-[#22C55E] focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* Right Column: Live Isolated Preview & High-Res Export */}
          <div className="wb-card flex flex-col gap-4 rounded-lg p-5 lg:col-span-7">
            {/* Export Controls Bar */}
            <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-muted)]">
                  <ImageIcon className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span>// LIVE_RENDER_PREVIEW</span>
                </div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                  {canvasWidth}px · PAD {canvasPadding}px · {pixelRatio}x
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Format */}
                  <div className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-xs">
                    {(["png", "jpg"] as HtmlExportFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setHtmlExportFormat(fmt)}
                        className={`rounded px-2.5 py-1 uppercase transition-colors cursor-pointer ${
                          htmlExportFormat === fmt
                            ? "bg-[#22C55E] font-semibold text-[#052E16]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>

                  {/* Pixel Ratio */}
                  <div className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-xs">
                    {([1, 2, 3] as PixelRatioOption[]).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setPixelRatio(ratio)}
                        className={`rounded px-2.5 py-1 transition-colors cursor-pointer ${
                          pixelRatio === ratio
                            ? "bg-[var(--bg-elevated)] font-semibold text-[#22C55E]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {ratio}x
                      </button>
                    ))}
                  </div>

                  {/* JPG Quality */}
                  {htmlExportFormat === "jpg" && (
                    <div className="inline-flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1 font-mono text-[11px]">
                      <span className="text-[var(--text-muted)]">Q</span>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={htmlJpgQuality}
                        onChange={(e) =>
                          setHtmlJpgQuality(Number(e.target.value))
                        }
                        className="w-20 accent-[#22C55E] cursor-pointer"
                      />
                      <span className="w-8 text-right text-[#22C55E]">
                        {htmlJpgQuality}%
                      </span>
                    </div>
                  )}
                </div>

                {/* Export Button */}
                <button
                  type="button"
                  disabled={isExportingHtml}
                  onClick={handleExportHtmlImage}
                  className="inline-flex items-center gap-2 rounded-md bg-[#22C55E] px-4 py-2 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  {isExportingHtml ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>RENDERING...</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span>匯出高解析圖片</span>
                    </>
                  )}
                </button>
              </div>

              {htmlExportError && (
                <div className="flex items-center gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 font-mono text-xs text-red-400">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{htmlExportError}</span>
                </div>
              )}
            </div>

            {/* Preview Stage */}
            <div className="bg-dot-grid flex-1 overflow-auto rounded-md border border-[var(--border-subtle)] p-4">
              <div className="inline-block min-w-full">
                <div
                  ref={previewTargetRef}
                  className={PREVIEW_SCOPE_CLASS}
                  style={{
                    width: `${canvasWidth}px`,
                    padding: `${canvasPadding}px`,
                    backgroundColor:
                      canvasBg === "transparent" ? "transparent" : canvasBg,
                  }}
                >
                  <style>{scopedCss}</style>
                  <div dangerouslySetInnerHTML={{ __html: sanitizedHtml }} />
                </div>
              </div>
            </div>

            {/* Export Telemetry Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 font-mono text-[11px]">
              {exportTelemetry ? (
                <>
                  <div className="flex flex-wrap items-center gap-3 text-[var(--text-secondary)]">
                    <span className="text-[#22C55E]">[EXPORT_OK]</span>
                    <span>
                      RES: {exportTelemetry.width}x{exportTelemetry.height}px (
                      {exportTelemetry.pixelRatio}x)
                    </span>
                    <span>SIZE: {formatBytes(exportTelemetry.fileSize)}</span>
                    <span>TIME: {exportTelemetry.elapsedMs}ms</span>
                  </div>
                  <span className="uppercase text-[var(--text-muted)]">
                    FMT: .{exportTelemetry.format}
                  </span>
                </>
              ) : (
                <span className="text-[var(--text-muted)]">
                  [READY] 調整左側 HTML/CSS 與畫布參數後，點擊右上角匯出高解析度圖片
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </ToolShell>
  );
}
