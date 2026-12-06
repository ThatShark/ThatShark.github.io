"use client";
/* eslint-disable @next/next/no-img-element */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Columns2,
  Crop,
  Download,
  Eraser,
  Eye,
  FileImage,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  Loader2,
  Lock,
  Maximize2,
  MoveHorizontal,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Unlock,
  Upload,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

type ExportFormat = "image/jpeg" | "image/png" | "image/webp";
type ActiveTab = "compress" | "transform" | "crop" | "scan" | "bg-remove";
type BgProcessStatus = "IDLE" | "LOADING_MODEL" | "PROCESSING" | "DONE" | "ERROR";
type BgModelVariant = "isnet_quint8" | "isnet_fp16" | "isnet";
type BgViewMode = "compare" | "result";
type BgPresetId = "checker" | "white" | "black" | "green" | "blue" | "red" | "custom";
type AspectPreset = "free" | "1:1" | "16:9" | "4:3";
type ScanMode = "grayscale" | "binary";
type RotationAngle = 0 | 90 | 180 | 270;
type DragHandle =
  | "move"
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w";

interface SourceImage {
  file: File;
  element: HTMLImageElement;
  fileName: string;
  fileSize: number;
  mimeType: string;
  naturalWidth: number;
  naturalHeight: number;
  objectUrl: string;
}

interface BgResultMeta {
  blob: Blob;
  url: string;
  size: number;
  elapsedMs: number;
  model: BgModelVariant;
}

interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ScanConfig {
  enabled: boolean;
  mode: ScanMode;
  whitenThreshold: number;
  contrast: number;
  sharpen: number;
  binaryThreshold: number;
}

interface NoticeState {
  type: "info" | "success" | "error";
  message: string;
}

interface DragState {
  handle: DragHandle;
  startClientX: number;
  startClientY: number;
  startCrop: CropRect;
}

const DEFAULT_SCAN_CONFIG: ScanConfig = {
  enabled: false,
  mode: "grayscale",
  whitenThreshold: 210,
  contrast: 35,
  sharpen: 40,
  binaryThreshold: 165,
};

const FORMAT_OPTIONS: {
  mime: ExportFormat;
  label: string;
  ext: string;
  supportsQuality: boolean;
}[] = [
  { mime: "image/jpeg", label: "JPG", ext: "jpg", supportsQuality: true },
  { mime: "image/png", label: "PNG", ext: "png", supportsQuality: false },
  { mime: "image/webp", label: "WEBP", ext: "webp", supportsQuality: true },
];

const ASPECT_OPTIONS: {
  id: AspectPreset;
  label: string;
  ratio: number | null;
}[] = [
  { id: "free", label: "自由 (FREE)", ratio: null },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
];

const MAX_PREVIEW_DIM = 1400;
const MAX_OUTPUT_DIM = 8192;

const BG_MODEL_OPTIONS: {
  id: BgModelVariant;
  label: string;
  badge: string;
  detail: string;
}[] = [
  {
    id: "isnet_quint8",
    label: "ISNET_QUINT8",
    badge: "快速 · ~40MB",
    detail: "8-bit 量化輕量模型，下載與推論最快",
  },
  {
    id: "isnet_fp16",
    label: "ISNET_FP16",
    badge: "均衡 · ~80MB",
    detail: "半精度平衡模型，細節與速度兼具（推薦）",
  },
  {
    id: "isnet",
    label: "ISNET_FULL",
    badge: "高精準 · ~160MB",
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

const CHECKERBOARD_DATA_URI = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' fill='%2318181b'/%3E%3Crect width='8' height='8' fill='%2327272a'/%3E%3Crect x='8' y='8' width='8' height='8' fill='%2327272a'/%3E%3C/svg%3E")`;

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function stripImageExtension(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, "") || "image";
}

function getAspectRatioValue(preset: AspectPreset): number | null {
  const found = ASPECT_OPTIONS.find((item) => item.id === preset);
  return found ? found.ratio : null;
}

function createCenteredCropForRatio(
  baseW: number,
  baseH: number,
  ratio: number | null,
  insetScale = 1
): CropRect {
  if (!ratio) {
    const w = Math.max(1, Math.round(baseW * insetScale));
    const h = Math.max(1, Math.round(baseH * insetScale));
    return {
      x: Math.round((baseW - w) / 2),
      y: Math.round((baseH - h) / 2),
      width: w,
      height: h,
    };
  }

  let w = baseW * insetScale;
  let h = w / ratio;
  if (h > baseH * insetScale) {
    h = baseH * insetScale;
    w = h * ratio;
  }
  const finalW = clamp(Math.round(w), 1, baseW);
  const finalH = clamp(Math.round(h), 1, baseH);
  return {
    x: Math.round((baseW - finalW) / 2),
    y: Math.round((baseH - finalH) / 2),
    width: finalW,
    height: finalH,
  };
}

function computeOtsuThreshold(imageData: ImageData): number {
  const { data } = imageData;
  const histogram = new Uint32Array(256);
  const totalPixels = data.length / 4;

  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    );
    histogram[lum]++;
  }

  let sumAll = 0;
  for (let t = 0; t < 256; t++) {
    sumAll += t * histogram[t];
  }

  let sumBg = 0;
  let weightBg = 0;
  let maxVariance = -1;
  let bestThreshold = 165;

  for (let t = 0; t < 256; t++) {
    weightBg += histogram[t];
    if (weightBg === 0) continue;
    const weightFg = totalPixels - weightBg;
    if (weightFg === 0) break;

    sumBg += t * histogram[t];
    const meanBg = sumBg / weightBg;
    const meanFg = (sumAll - sumBg) / weightFg;
    const diff = meanBg - meanFg;
    const variance = weightBg * weightFg * diff * diff;

    if (variance > maxVariance) {
      maxVariance = variance;
      bestThreshold = t;
    }
  }

  return clamp(bestThreshold, 40, 235);
}

function applyDocumentScanEffect(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: ScanConfig
): void {
  if (!config.enabled || width <= 0 || height <= 0) return;

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const pixelCount = width * height;

  // Step 1: Convert to luminance + background whitening + contrast boost
  const gray = new Float32Array(pixelCount);
  const whitePoint = clamp(config.whitenThreshold, 120, 255);
  const contrastFactor = 1 + (config.contrast / 100) * 1.6;
  const softKnee = Math.max(18, whitePoint * 0.12);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const alpha = data[idx + 3] / 255;
    // Composite transparent pixels over white for document scanning
    const r = data[idx] * alpha + 255 * (1 - alpha);
    const g = data[idx + 1] * alpha + 255 * (1 - alpha);
    const b = data[idx + 2] * alpha + 255 * (1 - alpha);

    let lum = 0.299 * r + 0.587 * g + 0.114 * b;

    // Background whitening / de-graying
    if (lum >= whitePoint) {
      lum = 255;
    } else if (whitePoint < 255) {
      // Stretch [0, whitePoint] -> [0, 255] with smooth lift near threshold
      const normalized = lum / whitePoint;
      const lifted =
        lum > whitePoint - softKnee
          ? normalized +
            (1 - normalized) * ((lum - (whitePoint - softKnee)) / softKnee) * 0.35
          : normalized;
      lum = lifted * 255;
    }

    // Contrast around midpoint 128
    lum = (lum - 128) * contrastFactor + 128;
    gray[i] = clamp(lum, 0, 255);
  }

  // Step 2: 3x3 Laplacian sharpen convolution kernel
  let processed = gray;
  if (config.sharpen > 0 && width >= 3 && height >= 3) {
    const k = (config.sharpen / 100) * 1.15;
    const centerWeight = 1 + 4 * k;
    const sharpened = new Float32Array(pixelCount);

    // Copy border pixels
    for (let x = 0; x < width; x++) {
      sharpened[x] = gray[x];
      sharpened[(height - 1) * width + x] = gray[(height - 1) * width + x];
    }
    for (let y = 0; y < height; y++) {
      sharpened[y * width] = gray[y * width];
      sharpened[y * width + (width - 1)] = gray[y * width + (width - 1)];
    }

    for (let y = 1; y < height - 1; y++) {
      const rowOffset = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = rowOffset + x;
        const val =
          gray[p] * centerWeight -
          k * (gray[p - 1] + gray[p + 1] + gray[p - width] + gray[p + width]);
        sharpened[p] = clamp(val, 0, 255);
      }
    }
    processed = sharpened;
  }

  // Step 3: Write grayscale or binary threshold output
  const isBinary = config.mode === "binary";
  const binThresh = clamp(config.binaryThreshold, 0, 255);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const val = isBinary
      ? processed[i] >= binThresh
        ? 255
        : 0
      : Math.round(processed[i]);
    data[idx] = val;
    data[idx + 1] = val;
    data[idx + 2] = val;
    data[idx + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
}

function drawTransformedSource(
  source: SourceImage,
  rotation: RotationAngle,
  flipH: boolean,
  flipV: boolean
): HTMLCanvasElement {
  const isSwapped = rotation === 90 || rotation === 270;
  const width = isSwapped ? source.naturalHeight : source.naturalWidth;
  const height = isSwapped ? source.naturalWidth : source.naturalHeight;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(
    source.element,
    -source.naturalWidth / 2,
    -source.naturalHeight / 2,
    source.naturalWidth,
    source.naturalHeight
  );
  ctx.restore();

  return canvas;
}

function renderPipelineToCanvas(params: {
  source: SourceImage;
  rotation: RotationAngle;
  flipH: boolean;
  flipV: boolean;
  crop: CropRect | null;
  targetWidth: number;
  targetHeight: number;
  scan: ScanConfig;
  fillWhiteBackground: boolean;
  targetCanvas?: HTMLCanvasElement;
}): HTMLCanvasElement {
  const {
    source,
    rotation,
    flipH,
    flipV,
    crop,
    targetWidth,
    targetHeight,
    scan,
    fillWhiteBackground,
    targetCanvas,
  } = params;

  const transformed = drawTransformedSource(source, rotation, flipH, flipV);
  const srcX = crop ? clamp(Math.round(crop.x), 0, transformed.width - 1) : 0;
  const srcY = crop ? clamp(Math.round(crop.y), 0, transformed.height - 1) : 0;
  const srcW = crop
    ? clamp(Math.round(crop.width), 1, transformed.width - srcX)
    : transformed.width;
  const srcH = crop
    ? clamp(Math.round(crop.height), 1, transformed.height - srcY)
    : transformed.height;

  const outCanvas = targetCanvas ?? document.createElement("canvas");
  const outW = clamp(Math.round(targetWidth), 1, MAX_OUTPUT_DIM);
  const outH = clamp(Math.round(targetHeight), 1, MAX_OUTPUT_DIM);
  outCanvas.width = outW;
  outCanvas.height = outH;

  const ctx = outCanvas.getContext("2d", { willReadFrequently: scan.enabled });
  if (!ctx) return outCanvas;

  ctx.clearRect(0, 0, outW, outH);
  if (fillWhiteBackground) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, outW, outH);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(transformed, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

  if (scan.enabled) {
    applyDocumentScanEffect(ctx, outW, outH, scan);
  }

  return outCanvas;
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mime: ExportFormat,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const q = mime === "image/png" ? undefined : clamp(quality / 100, 0.1, 1);
    canvas.toBlob((blob) => resolve(blob), mime, q);
  });
}

export function ImageEditor() {
  const [source, setSource] = useState<SourceImage | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("compress");
  const [notice, setNotice] = useState<NoticeState | null>(null);

  // Transform state
  const [rotation, setRotation] = useState<RotationAngle>(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);

  // Crop state
  const [appliedCrop, setAppliedCrop] = useState<CropRect | null>(null);
  const [isCropMode, setIsCropMode] = useState(false);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>("free");
  const [draftCrop, setDraftCrop] = useState<CropRect | null>(null);

  // Resize state
  const [outputWidth, setOutputWidth] = useState<number>(0);
  const [outputHeight, setOutputHeight] = useState<number>(0);
  const [lockAspect, setLockAspect] = useState<boolean>(true);

  // Document scan state
  const [scan, setScan] = useState<ScanConfig>(DEFAULT_SCAN_CONFIG);

  // AI Background Removal state
  const [bgModel, setBgModel] = useState<BgModelVariant>("isnet_fp16");
  const [bgStatus, setBgStatus] = useState<BgProcessStatus>("IDLE");
  const [bgProgress, setBgProgress] = useState<number>(0);
  const [bgProgressKey, setBgProgressKey] = useState<string>("");
  const [bgError, setBgError] = useState<string | null>(null);
  const [bgResult, setBgResult] = useState<BgResultMeta | null>(null);
  const [bgApplied, setBgApplied] = useState<boolean>(false);
  const [bgViewMode, setBgViewMode] = useState<BgViewMode>("compare");
  const [bgSliderPos, setBgSliderPos] = useState<number>(50);
  const [isDraggingBgSlider, setIsDraggingBgSlider] = useState<boolean>(false);
  const [bgPreset, setBgPreset] = useState<BgPresetId>("checker");
  const [bgCustomColor, setBgCustomColor] = useState<string>("#18181B");

  // Compression & export state
  const [exportFormat, setExportFormat] = useState<ExportFormat>("image/jpeg");
  const [quality, setQuality] = useState<number>(85);
  const [estimatedSize, setEstimatedSize] = useState<number | null>(null);
  const [isEstimating, setIsEstimating] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropOverlayRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const originalSourceRef = useRef<SourceImage | null>(null);
  const bgStageRef = useRef<HTMLDivElement | null>(null);
  const bgResultUrlRef = useRef<string | null>(null);
  const bgRunIdRef = useRef<number>(0);
  const estimateJobIdRef = useRef<number>(0);

  // Dimensions after rotation (before crop)
  const rotatedDims = useMemo(() => {
    if (!source) return { width: 0, height: 0 };
    const swapped = rotation === 90 || rotation === 270;
    return {
      width: swapped ? source.naturalHeight : source.naturalWidth,
      height: swapped ? source.naturalWidth : source.naturalHeight,
    };
  }, [source, rotation]);

  // Dimensions after rotation + appliedCrop (before resize)
  const croppedDims = useMemo(() => {
    if (!source) return { width: 0, height: 0 };
    if (appliedCrop) {
      return { width: appliedCrop.width, height: appliedCrop.height };
    }
    return rotatedDims;
  }, [source, appliedCrop, rotatedDims]);

  const showNotice = useCallback(
    (type: NoticeState["type"], message: string) => {
      setNotice({ type, message });
    },
    []
  );

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      bgRunIdRef.current += 1;
      if (sourceUrlRef.current) {
        URL.revokeObjectURL(sourceUrlRef.current);
        sourceUrlRef.current = null;
      }
      if (
        originalSourceRef.current &&
        originalSourceRef.current.objectUrl !== sourceUrlRef.current
      ) {
        URL.revokeObjectURL(originalSourceRef.current.objectUrl);
        originalSourceRef.current = null;
      }
      if (bgResultUrlRef.current) {
        URL.revokeObjectURL(bgResultUrlRef.current);
        bgResultUrlRef.current = null;
      }
    };
  }, []);

  const clearBgRemovalState = useCallback(() => {
    bgRunIdRef.current += 1;
    if (bgResultUrlRef.current) {
      URL.revokeObjectURL(bgResultUrlRef.current);
      bgResultUrlRef.current = null;
    }
    setBgResult(null);
    setBgStatus("IDLE");
    setBgProgress(0);
    setBgProgressKey("");
    setBgError(null);
    setBgApplied(false);
    setBgSliderPos(50);
    setBgViewMode("compare");
  }, []);

  const loadImageFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        showNotice("error", "不支援的檔案格式，請選擇 PNG、JPG、WEBP 或其他圖片檔。");
        return;
      }

      const nextUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        if (
          originalSourceRef.current &&
          originalSourceRef.current.objectUrl !== sourceUrlRef.current
        ) {
          URL.revokeObjectURL(originalSourceRef.current.objectUrl);
        }
        if (sourceUrlRef.current) {
          URL.revokeObjectURL(sourceUrlRef.current);
        }
        sourceUrlRef.current = nextUrl;

        const nextSource: SourceImage = {
          file,
          element: img,
          fileName: file.name || "pasted_image.png",
          fileSize: file.size,
          mimeType: file.type,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          objectUrl: nextUrl,
        };

        originalSourceRef.current = nextSource;
        clearBgRemovalState();
        setSource(nextSource);
        setRotation(0);
        setFlipH(false);
        setFlipV(false);
        setAppliedCrop(null);
        setDraftCrop(null);
        setIsCropMode(false);
        setAspectPreset("free");
        setOutputWidth(img.naturalWidth);
        setOutputHeight(img.naturalHeight);
        setLockAspect(true);
        setScan(DEFAULT_SCAN_CONFIG);

        if (file.type === "image/png") {
          setExportFormat("image/png");
        } else if (file.type === "image/webp") {
          setExportFormat("image/webp");
        } else {
          setExportFormat("image/jpeg");
        }

        showNotice(
          "success",
          `已載入 ${nextSource.fileName} (${img.naturalWidth}×${img.naturalHeight})`
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(nextUrl);
        showNotice("error", "圖片解碼失敗，檔案可能已損毀或瀏覽器不支援此編碼。");
      };
      img.src = nextUrl;
    },
    [showNotice, clearBgRemovalState]
  );

  // Global Ctrl+V / Cmd+V paste support
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            loadImageFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [loadImageFile]);

  const handleResetAll = useCallback(() => {
    if (!source) return;
    if (originalSourceRef.current && bgApplied) {
      if (
        sourceUrlRef.current &&
        sourceUrlRef.current !== originalSourceRef.current.objectUrl
      ) {
        URL.revokeObjectURL(sourceUrlRef.current);
      }
      sourceUrlRef.current = originalSourceRef.current.objectUrl;
      setSource(originalSourceRef.current);
      setBgApplied(false);
      setOutputWidth(originalSourceRef.current.naturalWidth);
      setOutputHeight(originalSourceRef.current.naturalHeight);
    } else {
      setOutputWidth(source.naturalWidth);
      setOutputHeight(source.naturalHeight);
    }
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setAppliedCrop(null);
    setDraftCrop(null);
    setIsCropMode(false);
    setAspectPreset("free");
    setLockAspect(true);
    setScan(DEFAULT_SCAN_CONFIG);
    setQuality(85);
    showNotice("info", "已重設所有編輯參數至原始圖片狀態。");
  }, [source, bgApplied, showNotice]);

  // AI Background Removal handlers
  const runBgRemoval = useCallback(async () => {
    const targetSource = originalSourceRef.current ?? source;
    if (!targetSource) return;

    const currentRunId = bgRunIdRef.current + 1;
    bgRunIdRef.current = currentRunId;

    if (bgResultUrlRef.current) {
      URL.revokeObjectURL(bgResultUrlRef.current);
      bgResultUrlRef.current = null;
    }
    setBgResult(null);
    setBgError(null);
    setBgStatus("LOADING_MODEL");
    setBgProgress(2);
    setBgProgressKey("init:runtime");
    setIsCropMode(false);

    const startTime = performance.now();

    try {
      const { removeBackground } = await import("@imgly/background-removal");
      if (bgRunIdRef.current !== currentRunId) return;

      const outputBlob = await removeBackground(targetSource.file, {
        model: bgModel,
        output: {
          format: "image/png",
          quality: 1,
        },
        progress: (key: string, current: number, total: number) => {
          if (bgRunIdRef.current !== currentRunId) return;
          const ratio =
            total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
          const isComputeStage =
            key.startsWith("compute:") || key.includes("inference");

          if (isComputeStage) {
            setBgStatus("PROCESSING");
            const pct = Math.round(70 + ratio * 28);
            setBgProgress((prev) => Math.max(prev, pct));
          } else {
            setBgStatus("LOADING_MODEL");
            const pct = Math.round(5 + ratio * 65);
            setBgProgress((prev) => Math.max(prev, pct));
          }
          setBgProgressKey(key);
        },
      });

      if (bgRunIdRef.current !== currentRunId) return;

      const elapsedMs = performance.now() - startTime;
      const outUrl = URL.createObjectURL(outputBlob);
      if (bgResultUrlRef.current) {
        URL.revokeObjectURL(bgResultUrlRef.current);
      }
      bgResultUrlRef.current = outUrl;

      setBgResult({
        blob: outputBlob,
        url: outUrl,
        size: outputBlob.size,
        elapsedMs,
        model: bgModel,
      });
      setBgProgress(100);
      setBgProgressKey("complete:image/png");
      setBgStatus("DONE");
      setBgSliderPos(50);
      setBgViewMode("compare");
      showNotice(
        "success",
        `AI 去背完成（${formatBytes(outputBlob.size)}，耗時 ${formatDuration(elapsedMs)}），可預覽對比、直接下載或套用至畫布。`
      );
    } catch (err) {
      if (bgRunIdRef.current !== currentRunId) return;
      const msg =
        err instanceof Error
          ? err.message
          : "模型載入或推論失敗，請確認網路連線（首次需下載模型）或改選輕量模型重試。";
      setBgError(msg);
      setBgStatus("ERROR");
    }
  }, [source, bgModel, showNotice]);

  const handleApplyBgCutoutToCanvas = useCallback(() => {
    if (!bgResult || !source) return;
    const cutoutFile = new File(
      [bgResult.blob],
      `${stripImageExtension(source.fileName)}_nobg.png`,
      { type: "image/png" }
    );
    const cutoutUrl = URL.createObjectURL(bgResult.blob);
    const img = new Image();
    img.onload = () => {
      if (
        sourceUrlRef.current &&
        sourceUrlRef.current !== originalSourceRef.current?.objectUrl
      ) {
        URL.revokeObjectURL(sourceUrlRef.current);
      }
      sourceUrlRef.current = cutoutUrl;
      setSource({
        file: cutoutFile,
        element: img,
        fileName: cutoutFile.name,
        fileSize: cutoutFile.size,
        mimeType: "image/png",
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        objectUrl: cutoutUrl,
      });
      setBgApplied(true);
      setExportFormat("image/png");
      setActiveTab("compress");
      showNotice("success", "已將透明去背結果套用至編輯畫布，可繼續裁切、縮放或匯出 PNG。");
    };
    img.onerror = () => {
      URL.revokeObjectURL(cutoutUrl);
      showNotice("error", "無法載入去背圖片至畫布。");
    };
    img.src = cutoutUrl;
  }, [bgResult, source, showNotice]);

  const handleRevertBgCutout = useCallback(() => {
    const orig = originalSourceRef.current;
    if (!orig || !bgApplied) return;
    if (sourceUrlRef.current && sourceUrlRef.current !== orig.objectUrl) {
      URL.revokeObjectURL(sourceUrlRef.current);
    }
    sourceUrlRef.current = orig.objectUrl;
    setSource(orig);
    setBgApplied(false);
    showNotice("info", "已還原為去背前的原始圖片。");
  }, [bgApplied, showNotice]);

  const handleDownloadBgPng = useCallback(() => {
    if (!bgResult || !source) return;
    const anchor = document.createElement("a");
    anchor.href = bgResult.url;
    anchor.download = `${stripImageExtension(source.fileName)}_nobg.png`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }, [bgResult, source]);

  const updateBgSliderFromClientX = useCallback((clientX: number) => {
    const el = bgStageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rawPct = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(100, Math.max(0, rawPct));
    setBgSliderPos(Math.round(clamped * 10) / 10);
  }, []);

  const handleBgSliderPointerDown = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (bgViewMode !== "compare" || !bgResult) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDraggingBgSlider(true);
    updateBgSliderFromClientX(event.clientX);
  };

  const handleBgSliderPointerMove = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!isDraggingBgSlider) return;
    updateBgSliderFromClientX(event.clientX);
  };

  const handleBgSliderPointerUp = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!isDraggingBgSlider) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDraggingBgSlider(false);
  };

  const handleBgSliderKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (bgViewMode !== "compare" || !bgResult) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setBgSliderPos((prev) => Math.max(0, Math.round(prev - 2)));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setBgSliderPos((prev) => Math.min(100, Math.round(prev + 2)));
    } else if (event.key === "Home") {
      event.preventDefault();
      setBgSliderPos(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setBgSliderPos(100);
    }
  };

  const isBgBusy = bgStatus === "LOADING_MODEL" || bgStatus === "PROCESSING";
  const showBgStage = activeTab === "bg-remove" && (Boolean(bgResult) || isBgBusy);

  const bgBackdropStyle = useMemo(() => {
    if (bgPreset === "checker") {
      return {
        backgroundImage: CHECKERBOARD_DATA_URI,
        backgroundRepeat: "repeat",
        backgroundSize: "16px 16px",
      };
    }
    if (bgPreset === "custom") {
      return { backgroundColor: bgCustomColor };
    }
    const found = BG_PRESETS.find((item) => item.id === bgPreset);
    return { backgroundColor: found?.hex ?? "#18181B" };
  }, [bgPreset, bgCustomColor]);

  // Transform actions (rotate / flip) also keep appliedCrop aligned
  const handleRotate = useCallback(
    (delta: 90 | -90) => {
      if (!source) return;
      const oldW = rotatedDims.width;
      const oldH = rotatedDims.height;

      setRotation((prev) => (((prev + delta) % 360 + 360) % 360) as RotationAngle);

      if (appliedCrop) {
        const nextCrop: CropRect =
          delta === 90
            ? {
                x: oldH - appliedCrop.y - appliedCrop.height,
                y: appliedCrop.x,
                width: appliedCrop.height,
                height: appliedCrop.width,
              }
            : {
                x: appliedCrop.y,
                y: oldW - appliedCrop.x - appliedCrop.width,
                width: appliedCrop.height,
                height: appliedCrop.width,
              };
        setAppliedCrop(nextCrop);
      }

      if (draftCrop) {
        const nextDraft: CropRect =
          delta === 90
            ? {
                x: oldH - draftCrop.y - draftCrop.height,
                y: draftCrop.x,
                width: draftCrop.height,
                height: draftCrop.width,
              }
            : {
                x: draftCrop.y,
                y: oldW - draftCrop.x - draftCrop.width,
                width: draftCrop.height,
                height: draftCrop.width,
              };
        setDraftCrop(nextDraft);
      }

      setOutputWidth(outputHeight);
      setOutputHeight(outputWidth);
    },
    [source, rotatedDims, appliedCrop, draftCrop, outputWidth, outputHeight]
  );

  const handleFlipH = useCallback(() => {
    if (!source) return;
    const W = rotatedDims.width;
    setFlipH((prev) => !prev);
    if (appliedCrop) {
      setAppliedCrop({
        ...appliedCrop,
        x: W - appliedCrop.x - appliedCrop.width,
      });
    }
    if (draftCrop) {
      setDraftCrop({
        ...draftCrop,
        x: W - draftCrop.x - draftCrop.width,
      });
    }
  }, [source, rotatedDims.width, appliedCrop, draftCrop]);

  const handleFlipV = useCallback(() => {
    if (!source) return;
    const H = rotatedDims.height;
    setFlipV((prev) => !prev);
    if (appliedCrop) {
      setAppliedCrop({
        ...appliedCrop,
        y: H - appliedCrop.y - appliedCrop.height,
      });
    }
    if (draftCrop) {
      setDraftCrop({
        ...draftCrop,
        y: H - draftCrop.y - draftCrop.height,
      });
    }
  }, [source, rotatedDims.height, appliedCrop, draftCrop]);

  // Resize handlers
  const handleWidthChange = useCallback(
    (rawValue: string) => {
      const parsed = Number.parseInt(rawValue, 10);
      if (Number.isNaN(parsed)) {
        setOutputWidth(0);
        return;
      }
      const nextW = clamp(parsed, 1, MAX_OUTPUT_DIM);
      setOutputWidth(nextW);
      if (lockAspect && croppedDims.width > 0 && croppedDims.height > 0) {
        const ratio = croppedDims.width / croppedDims.height;
        setOutputHeight(clamp(Math.round(nextW / ratio), 1, MAX_OUTPUT_DIM));
      }
    },
    [lockAspect, croppedDims]
  );

  const handleHeightChange = useCallback(
    (rawValue: string) => {
      const parsed = Number.parseInt(rawValue, 10);
      if (Number.isNaN(parsed)) {
        setOutputHeight(0);
        return;
      }
      const nextH = clamp(parsed, 1, MAX_OUTPUT_DIM);
      setOutputHeight(nextH);
      if (lockAspect && croppedDims.width > 0 && croppedDims.height > 0) {
        const ratio = croppedDims.width / croppedDims.height;
        setOutputWidth(clamp(Math.round(nextH * ratio), 1, MAX_OUTPUT_DIM));
      }
    },
    [lockAspect, croppedDims]
  );

  const handleScalePreset = useCallback(
    (percent: number) => {
      if (croppedDims.width <= 0 || croppedDims.height <= 0) return;
      const factor = percent / 100;
      setOutputWidth(
        clamp(Math.round(croppedDims.width * factor), 1, MAX_OUTPUT_DIM)
      );
      setOutputHeight(
        clamp(Math.round(croppedDims.height * factor), 1, MAX_OUTPUT_DIM)
      );
    },
    [croppedDims]
  );

  // Crop mode actions
  const enterCropMode = useCallback(() => {
    if (!source) return;
    setIsCropMode(true);
    setActiveTab("crop");
    if (appliedCrop) {
      setDraftCrop({ ...appliedCrop });
    } else {
      const ratio = getAspectRatioValue(aspectPreset);
      setDraftCrop(
        createCenteredCropForRatio(
          rotatedDims.width,
          rotatedDims.height,
          ratio,
          0.85
        )
      );
    }
  }, [source, appliedCrop, aspectPreset, rotatedDims]);

  const handleAspectPresetChange = useCallback(
    (preset: AspectPreset) => {
      setAspectPreset(preset);
      if (!source) return;
      const ratio = getAspectRatioValue(preset);
      if (!isCropMode) {
        setIsCropMode(true);
      }
      setDraftCrop(
        createCenteredCropForRatio(
          rotatedDims.width,
          rotatedDims.height,
          ratio,
          preset === "free" ? 0.85 : 0.9
        )
      );
    },
    [source, isCropMode, rotatedDims]
  );

  const handleApplyCrop = useCallback(() => {
    if (!draftCrop) return;
    const cleanCrop: CropRect = {
      x: clamp(Math.round(draftCrop.x), 0, Math.max(0, rotatedDims.width - 1)),
      y: clamp(Math.round(draftCrop.y), 0, Math.max(0, rotatedDims.height - 1)),
      width: clamp(Math.round(draftCrop.width), 1, rotatedDims.width),
      height: clamp(Math.round(draftCrop.height), 1, rotatedDims.height),
    };
    setAppliedCrop(cleanCrop);
    setOutputWidth(cleanCrop.width);
    setOutputHeight(cleanCrop.height);
    setIsCropMode(false);
    showNotice(
      "success",
      `已套用裁剪區域：${cleanCrop.width}×${cleanCrop.height} px`
    );
  }, [draftCrop, rotatedDims, showNotice]);

  const handleResetCrop = useCallback(() => {
    if (!source) return;
    setAppliedCrop(null);
    setOutputWidth(rotatedDims.width);
    setOutputHeight(rotatedDims.height);
    if (isCropMode) {
      const ratio = getAspectRatioValue(aspectPreset);
      setDraftCrop(
        createCenteredCropForRatio(
          rotatedDims.width,
          rotatedDims.height,
          ratio,
          0.85
        )
      );
    } else {
      setDraftCrop(null);
    }
    showNotice("info", "已重設裁剪範圍。");
  }, [source, rotatedDims, isCropMode, aspectPreset, showNotice]);

  // Interactive crop pointer handlers
  const handleCropPointerDown = useCallback(
    (handle: DragHandle, event: React.PointerEvent<HTMLDivElement>) => {
      if (!draftCrop) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragStateRef.current = {
        handle,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startCrop: { ...draftCrop },
      };
    },
    [draftCrop]
  );

  const handleCropPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current;
      const overlay = cropOverlayRef.current;
      if (!drag || !overlay || rotatedDims.width <= 0 || rotatedDims.height <= 0) {
        return;
      }

      const rect = overlay.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const scaleX = rotatedDims.width / rect.width;
      const scaleY = rotatedDims.height / rect.height;
      const dx = (event.clientX - drag.startClientX) * scaleX;
      const dy = (event.clientY - drag.startClientY) * scaleY;

      const baseW = rotatedDims.width;
      const baseH = rotatedDims.height;
      const minSize = Math.min(24, baseW, baseH);
      const start = drag.startCrop;
      const ratio = getAspectRatioValue(aspectPreset);

      if (drag.handle === "move") {
        const nextX = clamp(Math.round(start.x + dx), 0, baseW - start.width);
        const nextY = clamp(Math.round(start.y + dy), 0, baseH - start.height);
        setDraftCrop({
          x: nextX,
          y: nextY,
          width: start.width,
          height: start.height,
        });
        return;
      }

      if (!ratio) {
        let left = start.x;
        let top = start.y;
        let right = start.x + start.width;
        let bottom = start.y + start.height;

        if (drag.handle.includes("w")) {
          left = clamp(Math.round(start.x + dx), 0, right - minSize);
        }
        if (drag.handle.includes("e")) {
          right = clamp(
            Math.round(start.x + start.width + dx),
            left + minSize,
            baseW
          );
        }
        if (drag.handle.includes("n")) {
          top = clamp(Math.round(start.y + dy), 0, bottom - minSize);
        }
        if (drag.handle.includes("s")) {
          bottom = clamp(
            Math.round(start.y + start.height + dy),
            top + minSize,
            baseH
          );
        }

        setDraftCrop({
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
        });
        return;
      }

      // Fixed aspect ratio resizing
      const minW = Math.max(minSize, Math.round(minSize * ratio));
      let nextX = start.x;
      let nextY = start.y;
      let nextW = start.width;
      let nextH = start.height;

      if (drag.handle === "se") {
        const maxW = Math.min(baseW - start.x, (baseH - start.y) * ratio);
        nextW = clamp(start.width + dx, minW, Math.max(minW, maxW));
        nextH = nextW / ratio;
      } else if (drag.handle === "nw") {
        const anchorX = start.x + start.width;
        const anchorY = start.y + start.height;
        const maxW = Math.min(anchorX, anchorY * ratio);
        nextW = clamp(start.width - dx, minW, Math.max(minW, maxW));
        nextH = nextW / ratio;
        nextX = anchorX - nextW;
        nextY = anchorY - nextH;
      } else if (drag.handle === "ne") {
        const anchorY = start.y + start.height;
        const maxW = Math.min(baseW - start.x, anchorY * ratio);
        nextW = clamp(start.width + dx, minW, Math.max(minW, maxW));
        nextH = nextW / ratio;
        nextY = anchorY - nextH;
      } else if (drag.handle === "sw") {
        const anchorX = start.x + start.width;
        const maxW = Math.min(anchorX, (baseH - start.y) * ratio);
        nextW = clamp(start.width - dx, minW, Math.max(minW, maxW));
        nextH = nextW / ratio;
        nextX = anchorX - nextW;
      } else if (drag.handle === "e") {
        const maxW = Math.min(baseW - start.x, baseH * ratio);
        nextW = clamp(start.width + dx, minW, Math.max(minW, maxW));
        nextH = nextW / ratio;
        const centerY = start.y + start.height / 2;
        nextY = clamp(centerY - nextH / 2, 0, baseH - nextH);
      } else if (drag.handle === "w") {
        const anchorX = start.x + start.width;
        const maxW = Math.min(anchorX, baseH * ratio);
        nextW = clamp(start.width - dx, minW, Math.max(minW, maxW));
        nextH = nextW / ratio;
        nextX = anchorX - nextW;
        const centerY = start.y + start.height / 2;
        nextY = clamp(centerY - nextH / 2, 0, baseH - nextH);
      } else if (drag.handle === "s") {
        const maxH = Math.min(baseH - start.y, baseW / ratio);
        const minH = minW / ratio;
        nextH = clamp(start.height + dy, minH, Math.max(minH, maxH));
        nextW = nextH * ratio;
        const centerX = start.x + start.width / 2;
        nextX = clamp(centerX - nextW / 2, 0, baseW - nextW);
      } else if (drag.handle === "n") {
        const anchorY = start.y + start.height;
        const maxH = Math.min(anchorY, baseW / ratio);
        const minH = minW / ratio;
        nextH = clamp(start.height - dy, minH, Math.max(minH, maxH));
        nextW = nextH * ratio;
        nextY = anchorY - nextH;
        const centerX = start.x + start.width / 2;
        nextX = clamp(centerX - nextW / 2, 0, baseW - nextW);
      }

      const finalW = clamp(Math.round(nextW), 1, baseW);
      const finalH = clamp(Math.round(nextH), 1, baseH);
      setDraftCrop({
        x: clamp(Math.round(nextX), 0, baseW - finalW),
        y: clamp(Math.round(nextY), 0, baseH - finalH),
        width: finalW,
        height: finalH,
      });
    },
    [rotatedDims, aspectPreset]
  );

  const handleCropPointerUp = useCallback(() => {
    dragStateRef.current = null;
  }, []);

  // Auto Otsu threshold calculation for document binary scan
  const handleAutoOtsu = useCallback(() => {
    if (!source) return;
    const previewCanvas = previewCanvasRef.current;
    if (!previewCanvas || previewCanvas.width === 0 || previewCanvas.height === 0) {
      return;
    }
    const temp = renderPipelineToCanvas({
      source,
      rotation,
      flipH,
      flipV,
      crop: appliedCrop,
      targetWidth: Math.min(600, outputWidth || croppedDims.width),
      targetHeight: Math.min(600, outputHeight || croppedDims.height),
      scan: { ...scan, enabled: false },
      fillWhiteBackground: true,
    });
    const ctx = temp.getContext("2d");
    if (!ctx) return;
    const imgData = ctx.getImageData(0, 0, temp.width, temp.height);
    const otsu = computeOtsuThreshold(imgData);
    setScan((prev) => ({
      ...prev,
      enabled: true,
      mode: "binary",
      binaryThreshold: otsu,
    }));
    showNotice("info", `已套用 Otsu 自動二值化閾值：${otsu}`);
  }, [
    source,
    rotation,
    flipH,
    flipV,
    appliedCrop,
    outputWidth,
    outputHeight,
    croppedDims,
    scan,
    showNotice,
  ]);

  // Render preview canvas whenever parameters change
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!source || !canvas) return;

    const activeCrop = isCropMode ? null : appliedCrop;
    const logicalW = isCropMode
      ? rotatedDims.width
      : Math.max(1, outputWidth || croppedDims.width);
    const logicalH = isCropMode
      ? rotatedDims.height
      : Math.max(1, outputHeight || croppedDims.height);

    const scale = Math.min(
      1,
      MAX_PREVIEW_DIM / Math.max(logicalW, logicalH, 1)
    );
    const previewW = Math.max(1, Math.round(logicalW * scale));
    const previewH = Math.max(1, Math.round(logicalH * scale));

    renderPipelineToCanvas({
      source,
      rotation,
      flipH,
      flipV,
      crop: activeCrop,
      targetWidth: previewW,
      targetHeight: previewH,
      scan,
      fillWhiteBackground: exportFormat === "image/jpeg",
      targetCanvas: canvas,
    });
  }, [
    source,
    rotation,
    flipH,
    flipV,
    appliedCrop,
    isCropMode,
    rotatedDims,
    croppedDims,
    outputWidth,
    outputHeight,
    scan,
    exportFormat,
    showBgStage,
  ]);

  // Debounced accurate output size estimation via canvas.toBlob
  useEffect(() => {
    if (!source) {
      setEstimatedSize(null);
      return;
    }

    const safeW = Math.max(1, outputWidth || croppedDims.width);
    const safeH = Math.max(1, outputHeight || croppedDims.height);
    const jobId = ++estimateJobIdRef.current;
    setIsEstimating(true);

    const timer = window.setTimeout(() => {
      const fullCanvas = renderPipelineToCanvas({
        source,
        rotation,
        flipH,
        flipV,
        crop: appliedCrop,
        targetWidth: safeW,
        targetHeight: safeH,
        scan,
        fillWhiteBackground: exportFormat === "image/jpeg",
      });

      void canvasToBlobAsync(fullCanvas, exportFormat, quality).then((blob) => {
        if (estimateJobIdRef.current !== jobId) return;
        setEstimatedSize(blob ? blob.size : null);
        setIsEstimating(false);
      });
    }, 200);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    source,
    rotation,
    flipH,
    flipV,
    appliedCrop,
    outputWidth,
    outputHeight,
    croppedDims,
    scan,
    exportFormat,
    quality,
  ]);

  // Export & download
  const handleExport = useCallback(async () => {
    if (!source || isExporting) return;
    setIsExporting(true);
    try {
      const safeW = Math.max(1, outputWidth || croppedDims.width);
      const safeH = Math.max(1, outputHeight || croppedDims.height);
      const outCanvas = renderPipelineToCanvas({
        source,
        rotation,
        flipH,
        flipV,
        crop: appliedCrop,
        targetWidth: safeW,
        targetHeight: safeH,
        scan,
        fillWhiteBackground: exportFormat === "image/jpeg",
      });

      const blob = await canvasToBlobAsync(outCanvas, exportFormat, quality);
      if (!blob) {
        showNotice("error", "匯出失敗：Canvas 無法產生圖片資料。");
        return;
      }

      const formatInfo =
        FORMAT_OPTIONS.find((f) => f.mime === exportFormat) ?? FORMAT_OPTIONS[0];
      const downloadName = `${stripImageExtension(source.fileName)}_edited.${formatInfo.ext}`;
      const downloadUrl = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      window.setTimeout(() => {
        URL.revokeObjectURL(downloadUrl);
      }, 1500);

      setEstimatedSize(blob.size);
      showNotice(
        "success",
        `已匯出 ${downloadName} (${formatBytes(blob.size)})`
      );
    } finally {
      setIsExporting(false);
    }
  }, [
    source,
    isExporting,
    outputWidth,
    outputHeight,
    croppedDims,
    rotation,
    flipH,
    flipV,
    appliedCrop,
    scan,
    exportFormat,
    quality,
    showNotice,
  ]);

  const compressionStats = useMemo(() => {
    if (!source || estimatedSize === null || source.fileSize <= 0) {
      return null;
    }
    const delta = ((estimatedSize - source.fileSize) / source.fileSize) * 100;
    const sign = delta > 0 ? "+" : "";
    return {
      delta,
      label: `${sign}${delta.toFixed(1)}%`,
      isReduced: delta <= 0,
    };
  }, [source, estimatedSize]);

  const activeFormatMeta = useMemo(
    () =>
      FORMAT_OPTIONS.find((item) => item.mime === exportFormat) ??
      FORMAT_OPTIONS[0],
    [exportFormat]
  );

  const handleFileInputChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (file) {
      loadImageFile(file);
    }
    event.target.value = "";
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      loadImageFile(file);
    }
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingFile(false);
  };

  const cropBoxStyle = useMemo(() => {
    if (!draftCrop || rotatedDims.width <= 0 || rotatedDims.height <= 0) {
      return null;
    }
    return {
      left: `${(draftCrop.x / rotatedDims.width) * 100}%`,
      top: `${(draftCrop.y / rotatedDims.height) * 100}%`,
      width: `${(draftCrop.width / rotatedDims.width) * 100}%`,
      height: `${(draftCrop.height / rotatedDims.height) * 100}%`,
    };
  }, [draftCrop, rotatedDims]);

  const headerRight = source ? (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleResetAll}
        className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span>重設全部</span>
      </button>
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
      >
        <Upload className="h-3.5 w-3.5" />
        <span>更換圖片</span>
      </button>
      <button
        type="button"
        onClick={() => void handleExport()}
        disabled={isExporting}
        className="inline-flex items-center gap-1.5 rounded border border-[#22C55E] bg-[#22C55E] px-3.5 py-1.5 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:opacity-50"
      >
        <Download className="h-3.5 w-3.5" />
        <span>
          {isExporting ? "EXPORTING..." : `匯出 ${activeFormatMeta.label}`}
        </span>
      </button>
    </div>
  ) : undefined;

  return (
    <ToolShell
      category="圖片"
      title="圖片編輯器"
      description="本地端 HTML5 Canvas 圖片編輯工作台：支援品質壓縮、縮放旋轉翻轉、互動式裁剪、文檔掃描增強與 ONNX / WASM AI 去背。"
      headerRight={headerRight}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Status Notice Bar */}
      {notice && (
        <div
          className={`mb-4 flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
            notice.type === "error"
              ? "border-red-500/40 bg-red-500/10 text-red-300"
              : notice.type === "success"
                ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC]"
                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
          }`}
        >
          <div className="flex items-center gap-2 font-mono">
            {notice.type === "error" ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-mono text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            [DISMISS]
          </button>
        </div>
      )}

      {!source ? (
        /* Empty Upload Dropzone */
        <div className="flex flex-col gap-5">
          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`wb-card flex cursor-pointer flex-col items-center justify-center rounded-lg border-dashed px-6 py-16 text-center transition-colors ${
              isDraggingFile
                ? "border-[#22C55E] bg-[#22C55E]/5"
                : "hover:border-[var(--border-hover)]"
            }`}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
              <ImagePlus className="h-5 w-5 text-[#22C55E]" />
            </div>
            <h2 className="mt-4 text-base font-medium text-[var(--text-primary)]">
              點擊選擇圖片、拖曳檔案至此，或按 Ctrl+V 貼上
            </h2>
            <p className="mt-1.5 font-mono text-xs text-[var(--text-muted)]">
              支援 PNG / JPG / WEBP / GIF / BMP · 本地端處理
            </p>
            <div className="mt-5 inline-flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 font-mono text-xs text-[var(--text-primary)]">
              <Upload className="h-3.5 w-3.5 text-[#22C55E]" />
              <span>SELECT_IMAGE_FILE</span>
            </div>
          </div>

          {/* Capability Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              {
                code: "壓縮",
                title: "即時品質壓縮",
                desc: "JPG / PNG / WEBP 品質微調與即時檔案大小預估",
              },
              {
                code: "變形",
                title: "縮放旋轉翻轉",
                desc: "鎖定長寬比像素縮放、±90° 旋轉與雙軸鏡像翻轉",
              },
              {
                code: "裁剪",
                title: "互動式裁剪框",
                desc: "支援自由比例、1:1、16:9、4:3 與四角四邊拖曳",
              },
              {
                code: "掃描增強",
                title: "文檔掃描增強",
                desc: "像素級去灰底白化、對比度提升、3×3 銳化與二值化",
              },
              {
                code: "AI 去背",
                title: "本地端 AI 去背",
                desc: "ONNX / WASM 自動去背、前後對比與透明 PNG 匯出",
              },
            ].map((item) => (
              <div key={item.code} className="wb-card rounded-lg p-4">
                <div className="font-mono text-[10px] tracking-wider text-[#22C55E]">
                  {item.code}
                </div>
                <div className="mt-1.5 text-sm font-medium text-[var(--text-primary)]">
                  {item.title}
                </div>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Active Editor Workspace */
        <div
          className="flex flex-col gap-4"
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
        >
          {/* Telemetry / File Info Strip */}
          <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-xs">
              <div className="flex items-center gap-1.5 text-[var(--text-primary)]">
                <FileImage className="h-3.5 w-3.5 text-[#22C55E]" />
                <span className="max-w-[220px] truncate" title={source.fileName}>
                  {source.fileName}
                </span>
              </div>
              <span className="text-[var(--border-hover)]">|</span>
              <span className="text-[var(--text-secondary)]">
                SRC:{" "}
                <strong className="font-medium text-[var(--text-primary)]">
                  {source.naturalWidth}×{source.naturalHeight}
                </strong>{" "}
                ({formatBytes(source.fileSize)})
              </span>
              <span className="text-[var(--border-hover)]">|</span>
              <span className="text-[var(--text-secondary)]">
                OUT:{" "}
                <strong className="font-medium text-[var(--text-primary)]">
                  {outputWidth || croppedDims.width}×
                  {outputHeight || croppedDims.height}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              {rotation !== 0 && (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                  ROT:{rotation}°
                </span>
              )}
              {(flipH || flipV) && (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                  FLIP:{flipH ? "H" : ""}
                  {flipV ? "V" : ""}
                </span>
              )}
              {appliedCrop && (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                  CROPPED
                </span>
              )}
              {scan.enabled && (
                <span className="rounded border border-[#22C55E]/40 bg-[#22C55E]/10 px-2 py-0.5 text-[#22C55E]">
                  SCAN:{scan.mode.toUpperCase()}
                </span>
              )}
              {bgApplied && (
                <span className="rounded border border-[#22C55E]/40 bg-[#22C55E]/10 px-2 py-0.5 text-[#22C55E]">
                  AI_NOBG
                </span>
              )}
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 text-[var(--text-primary)]">
                {isEstimating
                  ? "EST: ..."
                  : `EST: ${estimatedSize !== null ? formatBytes(estimatedSize) : "--"}`}
              </span>
              {compressionStats && !isEstimating && (
                <span
                  className={`rounded border px-2 py-0.5 font-semibold ${
                    compressionStats.isReduced
                      ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-400"
                  }`}
                >
                  {compressionStats.label}
                </span>
              )}
            </div>
          </div>

          {/* Bento Main Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left: Canvas Preview Stage */}
            <div className="wb-card flex flex-col overflow-hidden rounded-lg lg:col-span-8">
              {/* Stage Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                  <span>
                    {showBgStage
                      ? isBgBusy
                        ? "AI 去背推論中..."
                        : "AI 去背預覽 · 左右拖曳對比"
                      : isCropMode
                        ? "裁剪視窗 · 拖曳調整範圍"
                        : "即時畫布預覽"}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {showBgStage && bgResult ? (
                    <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                      <button
                        type="button"
                        onClick={() => setBgViewMode("compare")}
                        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors cursor-pointer ${
                          bgViewMode === "compare"
                            ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Columns2 className="h-3 w-3" />
                        <span>對比模式</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBgViewMode("result")}
                        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors cursor-pointer ${
                          bgViewMode === "result"
                            ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Eye className="h-3 w-3" />
                        <span>僅看結果</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (isCropMode) {
                            setIsCropMode(false);
                          } else {
                            enterCropMode();
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                          isCropMode
                            ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Crop className="h-3 w-3" />
                        <span>{isCropMode ? "退出裁剪模式" : "互動裁剪"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setScan((prev) => ({
                            ...prev,
                            enabled: !prev.enabled,
                          }));
                          if (!scan.enabled) setActiveTab("scan");
                        }}
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                          scan.enabled
                            ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <ScanText className="h-3 w-3" />
                        <span>文檔掃描 {scan.enabled ? "ON" : "OFF"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsCropMode(false);
                          setActiveTab("bg-remove");
                        }}
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                          activeTab === "bg-remove" || bgApplied
                            ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Eraser className="h-3 w-3" />
                        <span>AI 去背</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Viewport Canvas Area */}
              <div
                className={`relative flex min-h-[380px] flex-1 items-center justify-center overflow-hidden p-4 sm:min-h-[480px] ${
                  isDraggingFile ? "ring-2 ring-inset ring-[#22C55E]" : ""
                }`}
                style={{
                  backgroundColor: "#09090B",
                  backgroundImage:
                    "radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
                  backgroundSize: "16px 16px",
                }}
              >
                {showBgStage ? (
                  bgResult ? (
                    <div
                      ref={bgStageRef}
                      onPointerDown={handleBgSliderPointerDown}
                      onPointerMove={handleBgSliderPointerMove}
                      onPointerUp={handleBgSliderPointerUp}
                      onPointerCancel={handleBgSliderPointerUp}
                      onKeyDown={handleBgSliderKeyDown}
                      tabIndex={bgViewMode === "compare" ? 0 : -1}
                      role={bgViewMode === "compare" ? "slider" : undefined}
                      aria-label="原圖與去背結果對比拉桿"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(bgSliderPos)}
                      className={`relative inline-block max-h-[520px] max-w-full overflow-hidden rounded border border-[var(--border-subtle)] select-none focus:outline-none focus:ring-1 focus:ring-[#22C55E] ${
                        bgViewMode === "compare"
                          ? "cursor-ew-resize touch-none"
                          : ""
                      }`}
                      style={bgBackdropStyle}
                    >
                      <img
                        src={bgResult.url}
                        alt="AI 去背結果"
                        draggable={false}
                        className="block max-h-[520px] w-auto max-w-full object-contain"
                      />

                      {bgViewMode === "compare" && (
                        <>
                          <img
                            src={
                              (originalSourceRef.current ?? source).objectUrl
                            }
                            alt="原始圖片"
                            draggable={false}
                            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                            style={{
                              clipPath: `inset(0 ${100 - bgSliderPos}% 0 0)`,
                            }}
                          />
                          <div
                            className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-[#22C55E]"
                            style={{ left: `${bgSliderPos}%` }}
                          >
                            <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#22C55E] bg-[#09090B] text-[#22C55E]">
                              <MoveHorizontal className="h-4 w-4" />
                            </div>
                          </div>
                          <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded border border-[var(--border-subtle)] bg-[#09090B]/85 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#FAFAFA]">
                            [BEFORE]
                          </span>
                          <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 rounded border border-[#22C55E]/50 bg-[#09090B]/85 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#22C55E]">
                            [AFTER]
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="relative inline-block max-h-[520px] max-w-full overflow-hidden rounded border border-[var(--border-subtle)] bg-[#09090B]">
                      <img
                        src={(originalSourceRef.current ?? source).objectUrl}
                        alt="處理中預覽"
                        draggable={false}
                        className="block max-h-[520px] w-auto max-w-full object-contain opacity-40"
                      />
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#09090B]/60 p-4 text-center">
                        <Loader2 className="h-7 w-7 animate-spin text-[#22C55E]" />
                        <div className="mt-3 font-mono text-xs font-medium text-[#FAFAFA]">
                          [{bgStatus}] {bgProgress}%
                        </div>
                        {bgProgressKey && (
                          <div className="mt-1 max-w-xs truncate font-mono text-[11px] text-[#A1A1AA]">
                            {bgProgressKey}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                ) : (
                  <div className="relative inline-block max-w-full select-none leading-none">
                    <canvas
                      ref={previewCanvasRef}
                      className="block max-h-[520px] max-w-full border border-[var(--border-subtle)]"
                      style={{
                        width: "auto",
                        height: "auto",
                        ...(bgApplied
                          ? {
                              backgroundImage: CHECKERBOARD_DATA_URI,
                              backgroundRepeat: "repeat",
                              backgroundSize: "16px 16px",
                            }
                          : { backgroundColor: "#111113" }),
                      }}
                    />

                    {/* Interactive Crop Overlay */}
                    {isCropMode && cropBoxStyle && draftCrop && (
                      <div
                        ref={cropOverlayRef}
                        onPointerMove={handleCropPointerMove}
                        onPointerUp={handleCropPointerUp}
                        onPointerCancel={handleCropPointerUp}
                        className="absolute inset-0 overflow-hidden touch-none"
                      >
                        {/* Darkened outside region using huge box-shadow on crop box */}
                        <div
                          style={{
                            ...cropBoxStyle,
                            boxShadow: "0 0 0 9999px rgba(9, 9, 11, 0.72)",
                          }}
                          onPointerDown={(e) => handleCropPointerDown("move", e)}
                          className="absolute cursor-move border border-[#22C55E]"
                        >
                          {/* Rule of thirds guides */}
                          <div className="pointer-events-none absolute inset-0">
                            <div className="absolute left-1/3 top-0 h-full w-px bg-[#22C55E]/35" />
                            <div className="absolute left-2/3 top-0 h-full w-px bg-[#22C55E]/35" />
                            <div className="absolute left-0 top-1/3 h-px w-full bg-[#22C55E]/35" />
                            <div className="absolute left-0 top-2/3 h-px w-full bg-[#22C55E]/35" />
                          </div>

                          {/* Live pixel badge inside crop box */}
                          <div className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-[#09090B]/85 px-1.5 py-0.5 font-mono text-[10px] text-[#22C55E]">
                            {draftCrop.width}×{draftCrop.height}
                          </div>

                          {/* Corner Handles */}
                          <div
                            onPointerDown={(e) => handleCropPointerDown("nw", e)}
                            className="absolute -left-1.5 -top-1.5 h-3.5 w-3.5 cursor-nwse-resize border border-[#052E16] bg-[#22C55E]"
                          />
                          <div
                            onPointerDown={(e) => handleCropPointerDown("ne", e)}
                            className="absolute -right-1.5 -top-1.5 h-3.5 w-3.5 cursor-nesw-resize border border-[#052E16] bg-[#22C55E]"
                          />
                          <div
                            onPointerDown={(e) => handleCropPointerDown("sw", e)}
                            className="absolute -bottom-1.5 -left-1.5 h-3.5 w-3.5 cursor-nesw-resize border border-[#052E16] bg-[#22C55E]"
                          />
                          <div
                            onPointerDown={(e) => handleCropPointerDown("se", e)}
                            className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize border border-[#052E16] bg-[#22C55E]"
                          />

                          {/* Edge Handles */}
                          <div
                            onPointerDown={(e) => handleCropPointerDown("n", e)}
                            className="absolute -top-1 left-1/2 h-2 w-6 -translate-x-1/2 cursor-ns-resize bg-[#22C55E]"
                          />
                          <div
                            onPointerDown={(e) => handleCropPointerDown("s", e)}
                            className="absolute -bottom-1 left-1/2 h-2 w-6 -translate-x-1/2 cursor-ns-resize bg-[#22C55E]"
                          />
                          <div
                            onPointerDown={(e) => handleCropPointerDown("w", e)}
                            className="absolute -left-1 top-1/2 h-6 w-2 -translate-y-1/2 cursor-ew-resize bg-[#22C55E]"
                          />
                          <div
                            onPointerDown={(e) => handleCropPointerDown("e", e)}
                            className="absolute -right-1 top-1/2 h-6 w-2 -translate-y-1/2 cursor-ew-resize bg-[#22C55E]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* BG Compare Slider Precision Footer */}
              {showBgStage && bgResult && bgViewMode === "compare" && (
                <div className="flex items-center gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    BEFORE
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={0.5}
                    value={bgSliderPos}
                    onChange={(e) => setBgSliderPos(Number(e.target.value))}
                    aria-label="調整左右對比位置"
                    className="h-1.5 flex-1 cursor-pointer appearance-none rounded-sm bg-[var(--border-subtle)] accent-[#22C55E]"
                  />
                  <span className="font-mono text-[11px] text-[#22C55E]">
                    AFTER
                  </span>
                  <span className="w-12 text-right font-mono text-[11px] text-[var(--text-secondary)]">
                    {Math.round(bgSliderPos)}%
                  </span>
                </div>
              )}

              {/* Crop Action Footer (Visible when in Crop Mode) */}
              {isCropMode && draftCrop && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
                    <span>X:{draftCrop.x}</span>
                    <span>Y:{draftCrop.y}</span>
                    <span className="text-[var(--text-primary)]">
                      {draftCrop.width}×{draftCrop.height} px
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetCrop}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                    >
                      重設裁剪
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyCrop}
                      className="inline-flex items-center gap-1 rounded border border-[#22C55E] bg-[#22C55E] px-3 py-1 font-mono text-xs font-semibold text-[#052E16] hover:bg-[#16A34A]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>套用裁剪</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Control Panel */}
            <div className="flex flex-col gap-4 lg:col-span-4">
              <div className="wb-card flex flex-1 flex-col overflow-hidden rounded-lg">
                {/* Control Tabs */}
                <div className="grid grid-cols-5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  {(
                    [
                      {
                        id: "compress",
                        label: "壓縮",
                        icon: SlidersHorizontal,
                      },
                      { id: "transform", label: "縮放", icon: Maximize2 },
                      { id: "crop", label: "裁剪", icon: Crop },
                      { id: "scan", label: "掃描", icon: ScanText },
                      { id: "bg-remove", label: "AI 去背", icon: Eraser },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          if (tab.id === "bg-remove") setIsCropMode(false);
                          setActiveTab(tab.id);
                        }}
                        className={`flex flex-col items-center justify-center gap-1 border-b-2 px-1 py-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? "border-[#22C55E] bg-[var(--bg-card)] text-[var(--text-primary)]"
                            : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                        }`}
                      >
                        <Icon
                          className={`h-3.5 w-3.5 ${
                            active ? "text-[#22C55E]" : ""
                          }`}
                        />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Tab Body */}
                <div className="flex-1 space-y-5 p-4">
                  {/* TAB 1: COMPRESS */}
                  {activeTab === "compress" && (
                    <div className="space-y-4">
                      <div>
                        <div className="mb-2 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                          // OUTPUT_FORMAT
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {FORMAT_OPTIONS.map((fmt) => {
                            const selected = exportFormat === fmt.mime;
                            return (
                              <button
                                key={fmt.mime}
                                type="button"
                                onClick={() => setExportFormat(fmt.mime)}
                                className={`rounded border py-2 font-mono text-xs font-medium transition-colors ${
                                  selected
                                    ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {fmt.label}
                              </button>
                            );
                          })}
                        </div>
                        {exportFormat === "image/jpeg" && (
                          <p className="mt-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                            JPG 匯出時透明背景將自動填白 (#FFFFFF)
                          </p>
                        )}
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                            // QUALITY_LEVEL
                          </span>
                          <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                            {activeFormatMeta.supportsQuality
                              ? `${quality}%`
                              : "LOSSLESS"}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          step={1}
                          value={quality}
                          disabled={!activeFormatMeta.supportsQuality}
                          onChange={(e) =>
                            setQuality(Number.parseInt(e.target.value, 10))
                          }
                          className="h-1.5 w-full cursor-pointer accent-[#22C55E] disabled:cursor-not-allowed disabled:opacity-40"
                        />
                        <div className="mt-2 flex items-center justify-between gap-1.5">
                          {[50, 75, 85, 95].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={!activeFormatMeta.supportsQuality}
                              onClick={() => setQuality(preset)}
                              className={`flex-1 rounded border py-1 font-mono text-[11px] transition-colors disabled:opacity-40 ${
                                quality === preset &&
                                activeFormatMeta.supportsQuality
                                  ? "border-[#22C55E] bg-[#22C55E]/10 text-[#22C55E]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {preset}%
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Size Comparison Card */}
                      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 font-mono text-xs">
                        <div className="mb-2 text-[10px] tracking-wider text-[var(--text-muted)]">
                          // SIZE_TELEMETRY
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--text-muted)]">
                              原始大小
                            </span>
                            <span className="text-[var(--text-primary)]">
                              {formatBytes(source.fileSize)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--text-muted)]">
                              預估輸出
                            </span>
                            <span className="text-[var(--text-primary)]">
                              {isEstimating
                                ? "計算中..."
                                : estimatedSize !== null
                                  ? formatBytes(estimatedSize)
                                  : "--"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5">
                            <span className="text-[var(--text-muted)]">
                              壓縮率
                            </span>
                            <span
                              className={
                                compressionStats
                                  ? compressionStats.isReduced
                                    ? "font-semibold text-[#22C55E]"
                                    : "font-semibold text-amber-400"
                                  : "text-[var(--text-muted)]"
                              }
                            >
                              {isEstimating
                                ? "..."
                                : compressionStats
                                  ? compressionStats.label
                                  : "--"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: TRANSFORM (RESIZE + ROTATE + FLIP) */}
                  {activeTab === "transform" && (
                    <div className="space-y-5">
                      {/* Resize */}
                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                            // RESIZE_PIXELS
                          </span>
                          <button
                            type="button"
                            onClick={() => setLockAspect((prev) => !prev)}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                              lockAspect
                                ? "border-[#22C55E]/50 bg-[#22C55E]/10 text-[#22C55E]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)]"
                            }`}
                          >
                            {lockAspect ? (
                              <Lock className="h-3 w-3" />
                            ) : (
                              <Unlock className="h-3 w-3" />
                            )}
                            <span>{lockAspect ? "鎖定比例" : "自由比例"}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="mb-1 block font-mono text-[10px] text-[var(--text-muted)]">
                              WIDTH (PX)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={MAX_OUTPUT_DIM}
                              value={outputWidth || ""}
                              onChange={(e) => handleWidthChange(e.target.value)}
                              className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[#22C55E]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-mono text-[10px] text-[var(--text-muted)]">
                              HEIGHT (PX)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={MAX_OUTPUT_DIM}
                              value={outputHeight || ""}
                              onChange={(e) =>
                                handleHeightChange(e.target.value)
                              }
                              className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[#22C55E]"
                            />
                          </div>
                        </div>

                        <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                          {[25, 50, 75, 100].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => handleScalePreset(pct)}
                              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Rotate & Flip */}
                      <div className="border-t border-[var(--border-subtle)] pt-4">
                        <div className="mb-2 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                          // ROTATE_AND_FLIP
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleRotate(-90)}
                            className="inline-flex items-center justify-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-2 font-mono text-xs text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>向左 90°</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRotate(90)}
                            className="inline-flex items-center justify-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-2 font-mono text-xs text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                            <span>向右 90°</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleFlipH}
                            className={`inline-flex items-center justify-center gap-1.5 rounded border py-2 font-mono text-xs transition-colors ${
                              flipH
                                ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <FlipHorizontal2 className="h-3.5 w-3.5" />
                            <span>水平翻轉</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleFlipV}
                            className={`inline-flex items-center justify-center gap-1.5 rounded border py-2 font-mono text-xs transition-colors ${
                              flipV
                                ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <FlipVertical2 className="h-3.5 w-3.5" />
                            <span>垂直翻轉</span>
                          </button>
                        </div>

                        {/* Transform State Readout */}
                        <div className="mt-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                          <div className="flex items-center justify-between">
                            <span className="text-[var(--text-muted)]">
                              ROTATION
                            </span>
                            <span className="text-[var(--text-primary)]">
                              {rotation}°
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between">
                            <span className="text-[var(--text-muted)]">
                              FLIP_STATE
                            </span>
                            <span className="text-[var(--text-primary)]">
                              H:{flipH ? "ON" : "OFF"} / V:
                              {flipV ? "ON" : "OFF"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: CROP */}
                  {activeTab === "crop" && (
                    <div className="space-y-4">
                      <div>
                        <div className="mb-2 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                          // CROP_OVERLAY_MODE
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (isCropMode) {
                              setIsCropMode(false);
                            } else {
                              enterCropMode();
                            }
                          }}
                          className={`flex w-full items-center justify-center gap-2 rounded border py-2 font-mono text-xs font-medium transition-colors ${
                            isCropMode
                              ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--border-hover)]"
                          }`}
                        >
                          <Crop className="h-3.5 w-3.5" />
                          <span>
                            {isCropMode ? "裁剪框作用中（點擊關閉）" : "開啟互動裁剪框"}
                          </span>
                        </button>
                      </div>

                      <div>
                        <div className="mb-2 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                          // ASPECT_RATIO_PRESET
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {ASPECT_OPTIONS.map((opt) => {
                            const selected = aspectPreset === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleAspectPresetChange(opt.id)}
                                className={`rounded border py-1.5 font-mono text-xs transition-colors ${
                                  selected
                                    ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Crop Coordinates Telemetry */}
                      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 font-mono text-xs">
                        <div className="mb-2 text-[10px] tracking-wider text-[var(--text-muted)]">
                          // CROP_COORDINATES
                        </div>
                        {draftCrop || appliedCrop ? (
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="text-[var(--text-muted)]">
                                X:{" "}
                              </span>
                              <span className="text-[var(--text-primary)]">
                                {(isCropMode ? draftCrop : appliedCrop)?.x ?? 0}{" "}
                                px
                              </span>
                            </div>
                            <div>
                              <span className="text-[var(--text-muted)]">
                                Y:{" "}
                              </span>
                              <span className="text-[var(--text-primary)]">
                                {(isCropMode ? draftCrop : appliedCrop)?.y ?? 0}{" "}
                                px
                              </span>
                            </div>
                            <div>
                              <span className="text-[var(--text-muted)]">
                                W:{" "}
                              </span>
                              <span className="text-[var(--text-primary)]">
                                {(isCropMode ? draftCrop : appliedCrop)
                                  ?.width ?? rotatedDims.width}{" "}
                                px
                              </span>
                            </div>
                            <div>
                              <span className="text-[var(--text-muted)]">
                                H:{" "}
                              </span>
                              <span className="text-[var(--text-primary)]">
                                {(isCropMode ? draftCrop : appliedCrop)
                                  ?.height ?? rotatedDims.height}{" "}
                                px
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="text-[var(--text-muted)]">
                            尚未套用裁剪（完整畫布 {rotatedDims.width}×
                            {rotatedDims.height} px）
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleResetCrop}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-2 font-mono text-xs text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                        >
                          重設裁剪
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyCrop}
                          disabled={!isCropMode || !draftCrop}
                          className="inline-flex items-center justify-center gap-1.5 rounded border border-[#22C55E] bg-[#22C55E] py-2 font-mono text-xs font-semibold text-[#052E16] hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>套用裁剪</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* TAB 4: DOCUMENT SCAN ENHANCEMENT */}
                  {activeTab === "scan" && (
                    <div className="space-y-4">
                      {/* Master Toggle */}
                      <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                        <div>
                          <div className="text-xs font-medium text-[var(--text-primary)]">
                            文檔掃描增強模式
                          </div>
                          <div className="font-mono text-[10px] text-[var(--text-muted)]">
                            PIXEL_LEVEL_CANVAS_FILTER
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={scan.enabled}
                          onClick={() =>
                            setScan((prev) => ({
                              ...prev,
                              enabled: !prev.enabled,
                            }))
                          }
                          className={`rounded border px-3 py-1 font-mono text-xs font-semibold transition-colors ${
                            scan.enabled
                              ? "border-[#22C55E] bg-[#22C55E] text-[#052E16]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                          }`}
                        >
                          {scan.enabled ? "ON" : "OFF"}
                        </button>
                      </div>

                      {/* Mode Selector */}
                      <div>
                        <div className="mb-1.5 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                          // SCAN_OUTPUT_MODE
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setScan((prev) => ({
                                ...prev,
                                enabled: true,
                                mode: "grayscale",
                              }))
                            }
                            className={`rounded border py-1.5 font-mono text-xs transition-colors ${
                              scan.mode === "grayscale"
                                ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]"
                            }`}
                          >
                            灰階增強
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setScan((prev) => ({
                                ...prev,
                                enabled: true,
                                mode: "binary",
                              }))
                            }
                            className={`rounded border py-1.5 font-mono text-xs transition-colors ${
                              scan.mode === "binary"
                                ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)]"
                            }`}
                          >
                            黑白二值化
                          </button>
                        </div>
                      </div>

                      {/* Sliders */}
                      <div className="space-y-3.5">
                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="text-[var(--text-secondary)]">
                              去灰底 / 背景白化閾值
                            </span>
                            <span className="font-mono text-[var(--text-primary)]">
                              {scan.whitenThreshold}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={120}
                            max={255}
                            step={1}
                            value={scan.whitenThreshold}
                            onChange={(e) =>
                              setScan((prev) => ({
                                ...prev,
                                enabled: true,
                                whitenThreshold: Number.parseInt(
                                  e.target.value,
                                  10
                                ),
                              }))
                            }
                            className="h-1.5 w-full cursor-pointer accent-[#22C55E]"
                          />
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="text-[var(--text-secondary)]">
                              增強對比度
                            </span>
                            <span className="font-mono text-[var(--text-primary)]">
                              +{scan.contrast}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={scan.contrast}
                            onChange={(e) =>
                              setScan((prev) => ({
                                ...prev,
                                enabled: true,
                                contrast: Number.parseInt(e.target.value, 10),
                              }))
                            }
                            className="h-1.5 w-full cursor-pointer accent-[#22C55E]"
                          />
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="text-[var(--text-secondary)]">
                              銳化強度 (3×3 Kernel)
                            </span>
                            <span className="font-mono text-[var(--text-primary)]">
                              {scan.sharpen}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={scan.sharpen}
                            onChange={(e) =>
                              setScan((prev) => ({
                                ...prev,
                                enabled: true,
                                sharpen: Number.parseInt(e.target.value, 10),
                              }))
                            }
                            className="h-1.5 w-full cursor-pointer accent-[#22C55E]"
                          />
                        </div>

                        {scan.mode === "binary" && (
                          <div className="border-t border-[var(--border-subtle)] pt-3">
                            <div className="mb-1 flex items-center justify-between text-xs">
                              <span className="text-[var(--text-secondary)]">
                                黑白二值化閾值
                              </span>
                              <span className="font-mono text-[var(--text-primary)]">
                                {scan.binaryThreshold}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={255}
                              step={1}
                              value={scan.binaryThreshold}
                              onChange={(e) =>
                                setScan((prev) => ({
                                  ...prev,
                                  enabled: true,
                                  binaryThreshold: Number.parseInt(
                                    e.target.value,
                                    10
                                  ),
                                }))
                              }
                              className="h-1.5 w-full cursor-pointer accent-[#22C55E]"
                            />
                            <button
                              type="button"
                              onClick={handleAutoOtsu}
                              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1.5 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[#22C55E] hover:text-[#22C55E]"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>自動計算最佳閾值 (OTSU)</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setScan(DEFAULT_SCAN_CONFIG)}
                        className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1.5 font-mono text-xs text-[var(--text-muted)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                      >
                        重設掃描參數
                      </button>
                    </div>
                  )}

                  {/* TAB 5: AI BACKGROUND REMOVAL */}
                  {activeTab === "bg-remove" && (
                    <div className="space-y-4">
                      <div>
                        <div className="mb-2 flex items-center justify-between font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                          <span>// ONNX_MODEL</span>
                          <span>LOCAL_WASM</span>
                        </div>
                        <div className="space-y-1.5">
                          {BG_MODEL_OPTIONS.map((opt) => {
                            const selected = bgModel === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isBgBusy}
                                onClick={() => setBgModel(opt.id)}
                                className={`w-full rounded-md border p-2 text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                                  selected
                                    ? "border-[#22C55E] bg-[var(--bg-elevated)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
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
                                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                                  {opt.detail}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Run / Re-run Button */}
                      <button
                        type="button"
                        disabled={isBgBusy}
                        onClick={() => void runBgRemoval()}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#22C55E] px-4 py-2 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        {isBgBusy ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>去背處理中 ({bgProgress}%)...</span>
                          </>
                        ) : bgResult ? (
                          <>
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>重新執行 AI 去背</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span>開始本地 AI 去背</span>
                          </>
                        )}
                      </button>

                      {/* Progress Bar */}
                      {(isBgBusy || bgStatus === "DONE") && (
                        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <span className="truncate text-[var(--text-secondary)]">
                              [{bgStatus}] {bgProgressKey || "ready"}
                            </span>
                            <span className="shrink-0 font-semibold text-[#22C55E]">
                              {bgProgress}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-[var(--bg-elevated)]">
                            <div
                              className="h-full bg-[#22C55E] transition-[width] duration-200"
                              style={{ width: `${bgProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Error Alert */}
                      {bgStatus === "ERROR" && bgError && (
                        <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-300">
                          <div className="font-mono text-[11px] font-semibold text-red-400">
                            [ERROR] 去背失敗
                          </div>
                          <p className="mt-1 break-words text-[11px] leading-relaxed">
                            {bgError}
                          </p>
                        </div>
                      )}

                      {/* Result Actions & Background Preview */}
                      {bgResult && (
                        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
                          <div className="flex items-center justify-between font-mono text-[11px]">
                            <span className="text-[#22C55E]">
                              去背完成 · {formatBytes(bgResult.size)}
                            </span>
                            <span className="text-[var(--text-muted)]">
                              {formatDuration(bgResult.elapsedMs)}
                            </span>
                          </div>

                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              onClick={handleApplyBgCutoutToCanvas}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-[#22C55E] bg-[#22C55E]/15 py-2 font-mono text-xs font-medium text-[#22C55E] transition-colors hover:bg-[#22C55E]/25 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>套用至畫布繼續編輯</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleDownloadBgPng}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-2 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>直接下載透明 PNG</span>
                            </button>

                            {bgApplied && (
                              <button
                                type="button"
                                onClick={handleRevertBgCutout}
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>還原去背前原圖</span>
                              </button>
                            )}
                          </div>

                          {/* Background Preview Swatches */}
                          <div>
                            <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                              <Palette className="h-3 w-3 text-[#22C55E]" />
                              <span>背景色預覽</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {BG_PRESETS.map((preset) => {
                                const active = bgPreset === preset.id;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => setBgPreset(preset.id)}
                                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[10px] transition-colors cursor-pointer ${
                                      active
                                        ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                        : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                                    }`}
                                  >
                                    <span
                                      className="h-3 w-3 rounded-xs border border-[var(--border-hover)]"
                                      style={
                                        preset.id === "checker"
                                          ? {
                                              backgroundImage:
                                                CHECKERBOARD_DATA_URI,
                                              backgroundSize: "8px 8px",
                                            }
                                          : { backgroundColor: preset.hex }
                                      }
                                    />
                                    <span>{preset.label}</span>
                                  </button>
                                );
                              })}
                              <label
                                className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                                  bgPreset === "custom"
                                    ? "border-[#22C55E] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                                }`}
                              >
                                <input
                                  type="color"
                                  value={bgCustomColor}
                                  onChange={(e) => {
                                    setBgCustomColor(e.target.value);
                                    setBgPreset("custom");
                                  }}
                                  className="h-3 w-3 cursor-pointer border-0 bg-transparent p-0"
                                  aria-label="自訂背景顏色"
                                />
                                <span>自訂</span>
                              </label>
                            </div>
                          </div>
                        </div>
                      )}

                      <p className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        首次使用需從 CDN 下載 ONNX 模型至瀏覽器快取，後續可離線執行，圖片絕不上傳至伺服器。
                      </p>
                    </div>
                  )}
                </div>

                {/* Persistent Export Footer */}
                <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
                  <div className="mb-3 flex items-center justify-between font-mono text-xs">
                    <span className="text-[var(--text-muted)]">
                      {activeFormatMeta.label} //{" "}
                      {outputWidth || croppedDims.width}×
                      {outputHeight || croppedDims.height}
                    </span>
                    <span className="text-[var(--text-primary)]">
                      {isEstimating
                        ? "計算中..."
                        : estimatedSize !== null
                          ? formatBytes(estimatedSize)
                          : "--"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExport()}
                    disabled={isExporting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded border border-[#22C55E] bg-[#22C55E] px-4 py-2.5 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    <span>
                      {isExporting
                        ? "EXPORTING_IMAGE..."
                        : `下載 ${stripImageExtension(source.fileName)}_edited.${activeFormatMeta.ext}`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </ToolShell>
  );
}
