"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Download,
  FastForward,
  Loader2,
  Music,
  Pause,
  Play,
  Rewind,
  Scissors,
  SkipForward,
  Sparkles,
  Square,
  Undo2,
  Upload,
  Volume2,
  AudioWaveform,
  X,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

// ==========================================
// 類型定義與常數
// ==========================================
type FadeCurveType = "equal-power" | "linear";
type ExportFormat = "wav" | "mp3";
type Mp3Bitrate = 320 | 192;
type ToastType = "info" | "success" | "error";

interface TrimUndoSnapshot {
  buffer: AudioBuffer;
  detectedStartSec: number;
  detectedEndSec: number;
  trimStartSec: number;
  trimEndSec: number;
}

interface ToastState {
  message: string;
  type: ToastType;
}

interface ActiveVoice {
  source: AudioBufferSourceNode;
  gainNode: GainNode;
  startCtxTime: number;
  endCtxTime: number;
  bufferOffset: number;
  fadeOutStartCtx: number;
}

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
  webkitOfflineAudioContext?: typeof OfflineAudioContext;
};

const SILENCE_THRESHOLD = 0.003; // 靜音振幅閾值 (約 -50dB)
const MIN_SELECTION_SEC = 0.2; // 最短有效選區長度
const LOOKAHEAD_SEC = 0.25; // 排程器提前預測秒數
const SCHEDULER_INTERVAL_MS = 50;
const CURVE_SAMPLES = 256;

// 預先建立 256 點等功率曲線表
const equalPowerFadeIn = new Float32Array(CURVE_SAMPLES);
const equalPowerFadeOut = new Float32Array(CURVE_SAMPLES);
for (let i = 0; i < CURVE_SAMPLES; i++) {
  const x = i / (CURVE_SAMPLES - 1);
  equalPowerFadeIn[i] = Math.sin(x * Math.PI * 0.5);
  equalPowerFadeOut[i] = Math.cos(x * Math.PI * 0.5);
}

// ==========================================
// 純函式工具
// ==========================================
function formatTime(sec: number, showHundredths = false): string {
  const safe = Number.isFinite(sec) && sec >= 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  const mStr = String(mins).padStart(2, "0");
  if (showHundredths) {
    const sStr = rem.toFixed(2).padStart(5, "0");
    return `${mStr}:${sStr}`;
  }
  const sStr = rem.toFixed(1).padStart(4, "0");
  return `${mStr}:${sStr}`;
}

function readWithFileReader(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error("FileReader 回傳非 ArrayBuffer 資料"));
      }
    };
    reader.onerror = () => reject(new Error("FileReader 讀取檔案失敗"));
    reader.readAsArrayBuffer(file);
  });
}

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") {
    return file.arrayBuffer().catch(() => readWithFileReader(file));
  }
  return readWithFileReader(file);
}

function decodeAudioDataSafe(
  ctx: AudioContext,
  arrayBuffer: ArrayBuffer
): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const bufferCopy = arrayBuffer.slice(0);
    let settled = false;
    const onSuccess = (decoded: AudioBuffer) => {
      if (!settled) {
        settled = true;
        resolve(decoded);
      }
    };
    const onError = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err || new Error("音訊解碼失敗"));
      }
    };

    try {
      const maybePromise = ctx.decodeAudioData(bufferCopy, onSuccess, onError);
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(onSuccess, onError);
      }
    } catch (err) {
      onError(err);
    }
  });
}

function detectSilenceBounds(buffer: AudioBuffer): {
  startSec: number;
  endSec: number;
} {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const numCh = buffer.numberOfChannels;
  const channels: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let startSample = 0;
  for (let i = 0; i < len; i++) {
    let peak = 0;
    for (let c = 0; c < numCh; c++) {
      const v = Math.abs(channels[c][i]);
      if (v > peak) peak = v;
    }
    if (peak >= SILENCE_THRESHOLD) {
      startSample = Math.max(0, i - Math.floor(sr * 0.005));
      break;
    }
  }

  let endSample = len - 1;
  for (let i = len - 1; i >= startSample; i--) {
    let peak = 0;
    for (let c = 0; c < numCh; c++) {
      const v = Math.abs(channels[c][i]);
      if (v > peak) peak = v;
    }
    if (peak >= SILENCE_THRESHOLD) {
      endSample = Math.min(len - 1, i + Math.floor(sr * 0.005));
      break;
    }
  }

  const startSec = startSample / sr;
  const endSec = endSample / sr;
  if (endSec - startSec < 0.2) {
    return { startSec: 0, endSec: buffer.duration };
  }
  return { startSec, endSec };
}

function computeWaveformPeaks(
  buffer: AudioBuffer,
  numBars = 700
): Float32Array {
  const numCh = buffer.numberOfChannels;
  const len = buffer.length;
  const blockSize = Math.max(1, Math.floor(len / numBars));
  const peaks = new Float32Array(numBars);
  const channels: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) {
    channels.push(buffer.getChannelData(c));
  }

  for (let i = 0; i < numBars; i++) {
    const start = i * blockSize;
    const end = Math.min(len, start + blockSize);
    let maxVal = 0;
    const step = Math.max(1, Math.floor((end - start) / 64));
    for (let j = start; j < end; j += step) {
      let sum = 0;
      for (let c = 0; c < numCh; c++) {
        sum += Math.abs(channels[c][j]);
      }
      const avg = sum / numCh;
      if (avg > maxVal) maxVal = avg;
    }
    peaks[i] = maxVal;
  }
  return peaks;
}

export function encodeWav16Bit(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // 標準 44-byte RIFF/WAVE 標頭
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(offset, Math.round(int16), true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

function floatToInt16(floatData: Float32Array): Int16Array {
  const len = floatData.length;
  const int16 = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const s = Math.max(-1, Math.min(1, floatData[i]));
    int16[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return int16;
}

async function encodeMp3FromBuffer(
  buffer: AudioBuffer,
  bitrate: Mp3Bitrate,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const totalSamples = buffer.length;

  const leftInt16 = floatToInt16(buffer.getChannelData(0));
  const rightInt16 =
    numChannels > 1 ? floatToInt16(buffer.getChannelData(1)) : undefined;

  const encoder = new Mp3Encoder(numChannels, sampleRate, bitrate);
  const chunkSize = 1152 * 16;
  const mp3Parts: ArrayBuffer[] = [];

  for (let i = 0; i < totalSamples; i += chunkSize) {
    const end = Math.min(totalSamples, i + chunkSize);
    const leftChunk = leftInt16.subarray(i, end);
    const encoded =
      numChannels > 1 && rightInt16
        ? encoder.encodeBuffer(leftChunk, rightInt16.subarray(i, end))
        : encoder.encodeBuffer(leftChunk);

    if (encoded.length > 0) {
      mp3Parts.push(new Uint8Array(encoded).buffer);
    }

    if (onProgress) {
      const pct = Math.min(99, Math.round((end / totalSamples) * 100));
      onProgress(pct);
    }

    // 定期讓出主執行緒以更新進度條與避免畫面卡頓
    if ((i / chunkSize) % 4 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Parts.push(new Uint8Array(flushed).buffer);
  }

  if (onProgress) onProgress(100);
  return new Blob(mp3Parts, { type: "audio/mpeg" });
}

// ==========================================
// 主元件：AudioEditor（無縫循環播放器 & WAV/MP3 離線烘焙）
// ==========================================
export function AudioEditor() {
  // React UI 狀態
  const [hasAudio, setHasAudio] = useState(false);
  const [fileName, setFileName] = useState(
    "將音訊檔案拖曳至視窗任意處，或點擊右側按鈕選擇檔案"
  );
  const [fileStatus, setFileStatus] = useState(
    "支援 MP3、WAV、OGG、M4A、FLAC、AAC、WebM 等瀏覽器可解碼格式"
  );
  const [isDecoding, setIsDecoding] = useState(false);
  const [decodingStatusText, setDecodingStatusText] = useState(
    "正在讀取與解碼音訊檔案..."
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isGlobalDragging, setIsGlobalDragging] = useState(false);
  const [isDropZoneHover, setIsDropZoneHover] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [loopCount, setLoopCount] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [userCrossfadeSec, setUserCrossfadeSec] = useState(2.0);
  const [fadeCurveType, setFadeCurveType] =
    useState<FadeCurveType>("equal-power");
  const [autoTrimEnabled, setAutoTrimEnabled] = useState(true);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [draggingHandle, setDraggingHandle] = useState<"start" | "end" | null>(
    null
  );
  const [undoCount, setUndoCount] = useState(0);

  const [exportFormat, setExportFormat] = useState<ExportFormat>("wav");
  const [mp3Bitrate, setMp3Bitrate] = useState<Mp3Bitrate>(320);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatusText, setExportStatusText] = useState("");

  // 音訊資訊快照（供 React 渲染用）
  const [audioMeta, setAudioMeta] = useState<{
    duration: number;
    sampleRate: number;
    numberOfChannels: number;
    detectedStartSec: number;
    detectedEndSec: number;
  } | null>(null);

  // DOM Refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const waveformContainerRef = useRef<HTMLDivElement | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentTimeDisplayRef = useRef<HTMLSpanElement | null>(null);
  const crossfadeIndicatorRef = useRef<HTMLSpanElement | null>(null);

  // Web Audio 引擎可變 Refs（避免 60fps / 50ms 排程器觸發 React 重繪與閉包過期）
  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const loadedFileBaseNameRef = useRef<string>("audio");
  const waveformPeaksRef = useRef<Float32Array>(new Float32Array(0));

  const detectedStartSecRef = useRef(0);
  const detectedEndSecRef = useRef(0);
  const trimStartSecRef = useRef(0);
  const trimEndSecRef = useRef(0);
  const autoTrimEnabledRef = useRef(true);
  const userCrossfadeSecRef = useRef(2.0);
  const fadeCurveTypeRef = useRef<FadeCurveType>("equal-power");
  const volumeRef = useRef(0.85);
  const undoStackRef = useRef<TrimUndoSnapshot[]>([]);
  const draggingHandleRef = useRef<"start" | "end" | null>(null);
  const justDraggedHandleRef = useRef(false);
  const suppressLiveSyncRef = useRef(false);

  const isPlayingRef = useRef(false);
  const pausedBufferOffsetRef = useRef(0);
  const loopCountRef = useRef(0);
  const activeVoicesRef = useRef<ActiveVoice[]>([]);
  const nextLoopCtxTimeRef = useRef(0);
  const schedulerTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const globalDragCounterRef = useRef(0);

  // ==========================================
  // 輔助計算（讀取最新 Ref）
  // ==========================================
  const getEffectiveStart = useCallback(() => {
    const buf = audioBufferRef.current;
    if (!buf) return 0;
    return Math.max(0, Math.min(trimStartSecRef.current, buf.duration));
  }, []);

  const getEffectiveEnd = useCallback(() => {
    const buf = audioBufferRef.current;
    if (!buf) return 0;
    const rawEnd = trimEndSecRef.current > 0 ? trimEndSecRef.current : buf.duration;
    return Math.max(getEffectiveStart() + 0.05, Math.min(rawEnd, buf.duration));
  }, [getEffectiveStart]);

  const getEffectiveDuration = useCallback(() => {
    return Math.max(0.1, getEffectiveEnd() - getEffectiveStart());
  }, [getEffectiveEnd, getEffectiveStart]);

  const getMaxAllowedCrossfade = useCallback(() => {
    if (!audioBufferRef.current) return 10;
    return Math.min(10, Math.floor(getEffectiveDuration() * 0.4 * 10) / 10);
  }, [getEffectiveDuration]);

  const getClampedCrossfade = useCallback(() => {
    return Math.max(
      0,
      Math.min(userCrossfadeSecRef.current, getMaxAllowedCrossfade())
    );
  }, [getMaxAllowedCrossfade]);

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    setToast({ message, type });
  }, []);

  const updateCurrentTimeDom = useCallback((sec: number) => {
    if (currentTimeDisplayRef.current) {
      currentTimeDisplayRef.current.textContent = formatTime(sec);
    }
  }, []);

  const updateCrossfadeBadgeDom = useCallback((active: boolean) => {
    const el = crossfadeIndicatorRef.current;
    if (!el) return;
    if (active) {
      el.classList.remove("hidden");
      el.classList.add("inline-flex");
    } else {
      el.classList.add("hidden");
      el.classList.remove("inline-flex");
    }
  }, []);

  const ensureAudioContext = useCallback(() => {
    if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
      const win = window as WindowWithWebkitAudio;
      const AudioCtxClass = window.AudioContext || win.webkitAudioContext;
      if (!AudioCtxClass) {
        throw new Error(
          "您的瀏覽器不支援 Web Audio API，請改用新版 Chrome、Edge、Firefox 或 Safari。"
        );
      }
      const ctx = new AudioCtxClass();
      const gain = ctx.createGain();
      gain.gain.value = volumeRef.current;
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      masterGainRef.current = gain;
    }
    if (audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  // ==========================================
  // 互動式波形 Canvas 繪製
  // ==========================================
  const drawWaveform = useCallback(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const dpr = window.devicePixelRatio || 1;

    ctx.clearRect(0, 0, width, height);
    const buffer = audioBufferRef.current;
    const peaks = waveformPeaksRef.current;
    if (!buffer || peaks.length === 0) return;

    const dur = buffer.duration;
    const effStart = getEffectiveStart();
    const effEnd = getEffectiveEnd();
    const cf = getClampedCrossfade();

    const startX = (effStart / dur) * width;
    const endX = (effEnd / dur) * width;
    const cfWidth = (cf / dur) * width;

    // 1. 繪製裁切選區外（含頭尾靜音）的深灰遮罩
    ctx.fillStyle = "rgba(63, 63, 70, 0.42)";
    if (startX > 0.5) ctx.fillRect(0, 0, startX, height);
    if (endX < width - 0.5) ctx.fillRect(endX, 0, width - endX, height);

    // 2. 繪製 Crossfade 重疊區間高亮
    if (cf > 0.01) {
      // 開頭淡入區（終端機綠）
      const gradIn = ctx.createLinearGradient(startX, 0, startX + cfWidth, 0);
      gradIn.addColorStop(0, "rgba(34, 197, 94, 0.24)");
      gradIn.addColorStop(1, "rgba(34, 197, 94, 0.03)");
      ctx.fillStyle = gradIn;
      ctx.fillRect(startX, 0, cfWidth, height);

      // 結尾淡出區（琥珀橘）
      const gradOut = ctx.createLinearGradient(endX - cfWidth, 0, endX, 0);
      gradOut.addColorStop(0, "rgba(245, 158, 11, 0.03)");
      gradOut.addColorStop(1, "rgba(245, 158, 11, 0.26)");
      ctx.fillStyle = gradOut;
      ctx.fillRect(endX - cfWidth, 0, cfWidth, height);
    }

    // 3. 繪製中線
    const midY = height / 2;
    ctx.strokeStyle = "rgba(161, 161, 170, 0.14)";
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // 4. 繪製波形柱狀
    const numBars = peaks.length;
    const barW = width / numBars;
    for (let i = 0; i < numBars; i++) {
      const x = i * barW;
      const t = (i / numBars) * dur;
      const amp = peaks[i];
      const barH = Math.max(2 * dpr, amp * height * 0.86);

      if (t < effStart || t > effEnd) {
        ctx.fillStyle = "rgba(113, 113, 122, 0.35)";
      } else if (cf > 0.01 && t <= effStart + cf) {
        ctx.fillStyle = "rgba(134, 239, 172, 0.9)";
      } else if (cf > 0.01 && t >= effEnd - cf) {
        ctx.fillStyle = "rgba(245, 158, 11, 0.85)";
      } else {
        ctx.fillStyle = "rgba(34, 197, 94, 0.72)";
      }

      ctx.fillRect(x, midY - barH / 2, Math.max(1, barW - 0.5 * dpr), barH);
    }

    // 5. 繪製播放頭（支援交叉銜接時的雙播放頭）
    let isCrossfadingNow = false;
    const audioCtx = audioCtxRef.current;
    const voices = activeVoicesRef.current;

    if (isPlayingRef.current && audioCtx && voices.length > 0) {
      const now = audioCtx.currentTime;
      const runningVoices = voices.filter(
        (v) => now >= v.startCtxTime && now <= v.endCtxTime
      );
      isCrossfadingNow = runningVoices.length >= 2;

      runningVoices.forEach((v, idx) => {
        const posSec = v.bufferOffset + (now - v.startCtxTime);
        const px = (posSec / dur) * width;
        const isFadingOut = runningVoices.length >= 2 && idx === 0;

        ctx.strokeStyle = isFadingOut ? "#F59E0B" : "#22C55E";
        ctx.lineWidth = 2.5 * dpr;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
        ctx.stroke();
      });
    } else {
      const px = (pausedBufferOffsetRef.current / dur) * width;
      ctx.strokeStyle = "#22C55E";
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }

    updateCrossfadeBadgeDom(isCrossfadingNow);
  }, [
    getClampedCrossfade,
    getEffectiveEnd,
    getEffectiveStart,
    updateCrossfadeBadgeDom,
  ]);

  const resizeCanvas = useCallback(() => {
    const container = waveformContainerRef.current;
    const canvas = waveformCanvasRef.current;
    if (!container || !canvas) return;
    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    drawWaveform();
  }, [drawWaveform]);

  // ==========================================
  // 雙軌精準排程 Crossfade 播放引擎
  // ==========================================
  const clearAllVoices = useCallback(() => {
    if (schedulerTimerRef.current !== null) {
      clearInterval(schedulerTimerRef.current);
      schedulerTimerRef.current = null;
    }
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    activeVoicesRef.current.forEach((v) => {
      try {
        v.source.onended = null;
        v.source.stop();
        v.source.disconnect();
        v.gainNode.disconnect();
      } catch {
        // ignore
      }
    });
    activeVoicesRef.current = [];
  }, []);

  const getCurrentPrimaryBufferTime = useCallback(() => {
    const audioCtx = audioCtxRef.current;
    const voices = activeVoicesRef.current;
    if (!isPlayingRef.current || !audioCtx || voices.length === 0) {
      return pausedBufferOffsetRef.current;
    }
    const now = audioCtx.currentTime;
    for (let i = voices.length - 1; i >= 0; i--) {
      const v = voices[i];
      if (now >= v.startCtxTime && now <= v.endCtxTime) {
        return v.bufferOffset + (now - v.startCtxTime);
      }
    }
    return pausedBufferOffsetRef.current;
  }, []);

  const scheduleVoice = useCallback(
    (startCtxTime: number, bufferOffset: number, fadeInDur: number) => {
      const audioCtx = audioCtxRef.current;
      const masterGain = masterGainRef.current;
      const audioBuffer = audioBufferRef.current;
      if (!audioCtx || !masterGain || !audioBuffer) return null;

      const effEnd = getEffectiveEnd();
      const cf = getClampedCrossfade();
      const playDuration = effEnd - bufferOffset;
      if (playDuration <= 0.01) return null;

      const source = audioCtx.createBufferSource();
      source.buffer = audioBuffer;

      const gainNode = audioCtx.createGain();
      source.connect(gainNode);
      gainNode.connect(masterGain);

      // 1. 淡入包絡
      if (fadeInDur > 0.005) {
        gainNode.gain.setValueAtTime(0, startCtxTime);
        if (fadeCurveTypeRef.current === "equal-power") {
          gainNode.gain.setValueCurveAtTime(
            equalPowerFadeIn,
            startCtxTime,
            fadeInDur
          );
        } else {
          gainNode.gain.linearRampToValueAtTime(1, startCtxTime + fadeInDur);
        }
      } else {
        gainNode.gain.setValueAtTime(1, startCtxTime);
      }

      // 2. 結尾淡出包絡
      const actualFadeOut = Math.min(cf, Math.max(0, playDuration - fadeInDur));
      const fadeOutStartCtx = startCtxTime + playDuration - actualFadeOut;
      if (actualFadeOut > 0.005) {
        gainNode.gain.setValueAtTime(1, fadeOutStartCtx);
        if (fadeCurveTypeRef.current === "equal-power") {
          gainNode.gain.setValueCurveAtTime(
            equalPowerFadeOut,
            fadeOutStartCtx,
            actualFadeOut
          );
        } else {
          gainNode.gain.linearRampToValueAtTime(0, startCtxTime + playDuration);
        }
      }

      source.start(startCtxTime, bufferOffset, playDuration);

      const voice: ActiveVoice = {
        source,
        gainNode,
        startCtxTime,
        endCtxTime: startCtxTime + playDuration,
        bufferOffset,
        fadeOutStartCtx,
      };

      source.onended = () => {
        activeVoicesRef.current = activeVoicesRef.current.filter(
          (v) => v !== voice
        );
      };

      activeVoicesRef.current.push(voice);
      return voice;
    },
    [getClampedCrossfade, getEffectiveEnd]
  );

  const schedulerTick = useCallback(() => {
    const audioCtx = audioCtxRef.current;
    if (!isPlayingRef.current || !audioBufferRef.current || !audioCtx) return;

    const now = audioCtx.currentTime;
    while (nextLoopCtxTimeRef.current < now + LOOKAHEAD_SEC) {
      const effStart = getEffectiveStart();
      const effEnd = getEffectiveEnd();
      const cf = getClampedCrossfade();

      scheduleVoice(nextLoopCtxTimeRef.current, effStart, cf);
      loopCountRef.current += 1;
      setLoopCount(loopCountRef.current);

      const cycleLen = Math.max(0.05, effEnd - effStart - cf);
      nextLoopCtxTimeRef.current += cycleLen;
    }
  }, [getClampedCrossfade, getEffectiveEnd, getEffectiveStart, scheduleVoice]);

  const startAnimationLoop = useCallback(() => {
    const frame = () => {
      if (!isPlayingRef.current) return;
      updateCurrentTimeDom(getCurrentPrimaryBufferTime());
      drawWaveform();
      rafIdRef.current = requestAnimationFrame(frame);
    };
    rafIdRef.current = requestAnimationFrame(frame);
  }, [drawWaveform, getCurrentPrimaryBufferTime, updateCurrentTimeDom]);

  const startPlayback = useCallback(
    (fromBufferOffset: number) => {
      if (!audioBufferRef.current) return;
      const ctx = ensureAudioContext();
      clearAllVoices();

      const effStart = getEffectiveStart();
      const effEnd = getEffectiveEnd();
      const startOffset = Math.max(
        effStart,
        Math.min(fromBufferOffset, effEnd - 0.05)
      );

      const now = ctx.currentTime + 0.02;
      const cf = getClampedCrossfade();

      scheduleVoice(now, startOffset, 0);

      const remaining = effEnd - startOffset;
      nextLoopCtxTimeRef.current = now + Math.max(0.05, remaining - cf);

      isPlayingRef.current = true;
      setIsPlaying(true);

      schedulerTimerRef.current = setInterval(
        schedulerTick,
        SCHEDULER_INTERVAL_MS
      );
      startAnimationLoop();
    },
    [
      clearAllVoices,
      ensureAudioContext,
      getClampedCrossfade,
      getEffectiveEnd,
      getEffectiveStart,
      scheduleVoice,
      schedulerTick,
      startAnimationLoop,
    ]
  );

  const pausePlayback = useCallback(() => {
    if (!isPlayingRef.current || !audioCtxRef.current) return;
    pausedBufferOffsetRef.current = getCurrentPrimaryBufferTime();
    clearAllVoices();
    isPlayingRef.current = false;
    setIsPlaying(false);
    updateCurrentTimeDom(pausedBufferOffsetRef.current);
    drawWaveform();
  }, [
    clearAllVoices,
    drawWaveform,
    getCurrentPrimaryBufferTime,
    updateCurrentTimeDom,
  ]);

  const stopPlayback = useCallback(
    (resetLoopCounter = true) => {
      clearAllVoices();
      isPlayingRef.current = false;
      setIsPlaying(false);
      pausedBufferOffsetRef.current = getEffectiveStart();
      if (resetLoopCounter) {
        loopCountRef.current = 0;
        setLoopCount(0);
      }
      updateCurrentTimeDom(pausedBufferOffsetRef.current);
      updateCrossfadeBadgeDom(false);
      drawWaveform();
    },
    [
      clearAllVoices,
      drawWaveform,
      getEffectiveStart,
      updateCrossfadeBadgeDom,
      updateCurrentTimeDom,
    ]
  );

  const seekTo = useCallback(
    (targetSec: number) => {
      if (!audioBufferRef.current) return;
      const effStart = getEffectiveStart();
      const effEnd = getEffectiveEnd();
      const clamped = Math.max(effStart, Math.min(targetSec, effEnd - 0.05));
      pausedBufferOffsetRef.current = clamped;
      updateCurrentTimeDom(clamped);

      if (isPlayingRef.current) {
        startPlayback(clamped);
      } else {
        drawWaveform();
      }
    },
    [
      drawWaveform,
      getEffectiveEnd,
      getEffectiveStart,
      startPlayback,
      updateCurrentTimeDom,
    ]
  );

  // ==========================================
  // 檔案載入、解碼與 8 秒範例音訊合成
  // ==========================================
  const applyDecodedBuffer = useCallback(
    (
      decodedBuffer: AudioBuffer,
      displayName: string,
      baseName: string,
      options?: {
        clearUndo?: boolean;
        customTrim?: { startSec: number; endSec: number };
      }
    ) => {
      audioBufferRef.current = decodedBuffer;
      loadedFileBaseNameRef.current = baseName || "audio";

      const bounds = detectSilenceBounds(decodedBuffer);
      detectedStartSecRef.current = bounds.startSec;
      detectedEndSecRef.current = bounds.endSec;

      const nextStart = options?.customTrim
        ? options.customTrim.startSec
        : autoTrimEnabledRef.current
          ? bounds.startSec
          : 0;
      const nextEnd = options?.customTrim
        ? options.customTrim.endSec
        : autoTrimEnabledRef.current
          ? bounds.endSec
          : decodedBuffer.duration;

      trimStartSecRef.current = nextStart;
      trimEndSecRef.current = nextEnd;
      suppressLiveSyncRef.current = true;
      setTrimStartSec(nextStart);
      setTrimEndSec(nextEnd);

      if (options?.clearUndo !== false) {
        undoStackRef.current = [];
        setUndoCount(0);
      }

      waveformPeaksRef.current = computeWaveformPeaks(decodedBuffer, 700);
      pausedBufferOffsetRef.current = nextStart;
      loopCountRef.current = 0;

      setLoopCount(0);
      setHasAudio(true);
      setFileName(displayName);
      setFileStatus(
        `載入完成 · ${decodedBuffer.sampleRate} Hz · ${decodedBuffer.numberOfChannels} 聲道 · 長度 ${formatTime(decodedBuffer.duration, true)}`
      );
      setAudioMeta({
        duration: decodedBuffer.duration,
        sampleRate: decodedBuffer.sampleRate,
        numberOfChannels: decodedBuffer.numberOfChannels,
        detectedStartSec: bounds.startSec,
        detectedEndSec: bounds.endSec,
      });

      updateCurrentTimeDom(nextStart);
      requestAnimationFrame(() => {
        resizeCanvas();
      });
    },
    [resizeCanvas, updateCurrentTimeDom]
  );

  const loadAudioFile = useCallback(
    async (file: File) => {
      if (!file) return;
      stopPlayback(true);
      setToast(null);

      const baseName =
        (file.name || "audio").replace(/\.[^/.]+$/, "") || "audio";
      setFileName(file.name || "已選擇音訊檔案");
      setFileStatus("正在讀取與解碼...");
      setDecodingStatusText(`正在讀取與解碼「${file.name}」...`);
      setIsDecoding(true);

      try {
        const ctx = ensureAudioContext();
        const arrayBuffer = await readFileAsArrayBuffer(file);
        if (!arrayBuffer || arrayBuffer.byteLength === 0) {
          throw new Error("檔案內容為空，無法讀取。");
        }

        setDecodingStatusText("正在以 Web Audio API 解碼音訊...");
        const decoded = await decodeAudioDataSafe(ctx, arrayBuffer);

        applyDecodedBuffer(decoded, file.name, baseName);
        showToast(
          `「${file.name}」載入完成！可立即播放試聽、裁切選區或離線烘焙 WAV / MP3。`,
          "success"
        );
      } catch (err) {
        console.error("音訊載入失敗:", err);
        audioBufferRef.current = null;
        waveformPeaksRef.current = new Float32Array(0);
        setHasAudio(false);
        setAudioMeta(null);
        setFileStatus("載入失敗，請嘗試其他音訊檔案（如 MP3、WAV、OGG）");
        showToast(
          `無法解碼「${file.name}」：請確認檔案未損毀且為瀏覽器支援的音訊格式。`,
          "error"
        );
      } finally {
        setIsDecoding(false);
      }
    },
    [applyDecodedBuffer, ensureAudioContext, showToast, stopPlayback]
  );

  const loadDemoAudio = useCallback(async () => {
    stopPlayback(true);
    setToast(null);
    setDecodingStatusText("正在合成 8 秒測試範例音訊...");
    setIsDecoding(true);

    try {
      const sampleRate = 44100;
      const totalDuration = 8.4; // 含頭尾各 0.2s 靜音，中間 8.0s 音樂
      const win = window as WindowWithWebkitAudio;
      const OfflineCtxClass =
        window.OfflineAudioContext || win.webkitOfflineAudioContext;
      if (!OfflineCtxClass) {
        throw new Error("瀏覽器不支援 OfflineAudioContext");
      }
      const offlineCtx = new OfflineCtxClass(
        2,
        Math.round(totalDuration * sampleRate),
        sampleRate
      );

      const master = offlineCtx.createGain();
      master.gain.value = 0.45;
      master.connect(offlineCtx.destination);

      // 4 個和弦（Am7 -> Fmaj7 -> Cmaj7 -> G6），每個 2 秒
      const chords = [
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 261.63, 329.63, 392.0], // Cmaj7
        [196.0, 246.94, 293.66, 329.63], // G6
      ];

      const startOffset = 0.2;
      chords.forEach((notes, chordIdx) => {
        const t0 = startOffset + chordIdx * 2.0;
        const t1 = t0 + 2.05;

        notes.forEach((freq, noteIdx) => {
          const osc = offlineCtx.createOscillator();
          const filter = offlineCtx.createBiquadFilter();
          const env = offlineCtx.createGain();

          osc.type = noteIdx === 0 ? "triangle" : "sine";
          osc.frequency.setValueAtTime(freq, t0);

          filter.type = "lowpass";
          filter.frequency.setValueAtTime(1400, t0);

          env.gain.setValueAtTime(0.0001, t0);
          env.gain.linearRampToValueAtTime(0.22 / notes.length, t0 + 0.18);
          env.gain.setValueAtTime(0.2 / notes.length, t1 - 0.25);
          env.gain.linearRampToValueAtTime(0.0001, t1);

          osc.connect(filter);
          filter.connect(env);
          env.connect(master);

          osc.start(t0);
          osc.stop(t1 + 0.02);
        });
      });

      const rendered = await offlineCtx.startRendering();
      applyDecodedBuffer(
        rendered,
        "範例和弦樂段 (Demo Synth Loop · 8s)",
        "demo_synth_loop"
      );
      showToast(
        "已載入內建 8 秒測試範例音訊！請按播放或直接點「跳至接縫前 5 秒試聽」。",
        "success"
      );
    } catch (err) {
      console.error("合成範例音訊失敗:", err);
      showToast(
        "無法合成測試範例音訊，請確認瀏覽器支援 Web Audio API。",
        "error"
      );
    } finally {
      setIsDecoding(false);
    }
  }, [applyDecodedBuffer, showToast, stopPlayback]);

  // ==========================================
  // OfflineAudioContext 離線烘焙與 WAV / MP3 匯出
  // ==========================================
  const bakeAndExportAudio = useCallback(async () => {
    const audioBuffer = audioBufferRef.current;
    if (!audioBuffer || isExporting) return;

    setIsExporting(true);
    setExportProgress(5);
    setExportStatusText("正在透過 OfflineAudioContext 離線烘焙音軌...");

    try {
      const startTime = getEffectiveStart();
      const endTime = getEffectiveEnd();
      const D = endTime - startTime;
      const C = getClampedCrossfade();
      const L = C > 0.001 ? D - C : D;

      const sampleRate = audioBuffer.sampleRate;
      const numChannels = audioBuffer.numberOfChannels;
      const totalFrames = Math.max(1, Math.round(L * sampleRate));

      const win = window as WindowWithWebkitAudio;
      const OfflineCtxClass =
        window.OfflineAudioContext || win.webkitOfflineAudioContext;
      if (!OfflineCtxClass) {
        throw new Error("瀏覽器不支援 OfflineAudioContext");
      }
      const offlineCtx = new OfflineCtxClass(
        numChannels,
        totalFrames,
        sampleRate
      );

      if (C > 0.001) {
        // 音軌 1（主體 + 結尾淡出）
        const src1 = offlineCtx.createBufferSource();
        src1.buffer = audioBuffer;
        const gain1 = offlineCtx.createGain();
        const fadeStart = Math.max(0, L - C);

        gain1.gain.setValueAtTime(1, 0);
        if (fadeCurveTypeRef.current === "equal-power") {
          gain1.gain.setValueAtTime(1, fadeStart);
          gain1.gain.setValueCurveAtTime(equalPowerFadeOut, fadeStart, C);
        } else {
          gain1.gain.setValueAtTime(1, fadeStart);
          gain1.gain.linearRampToValueAtTime(0, L);
        }

        src1.connect(gain1);
        gain1.connect(offlineCtx.destination);
        src1.start(0, startTime + C, L);

        // 音軌 2（開頭淡入重疊至結尾）
        const src2 = offlineCtx.createBufferSource();
        src2.buffer = audioBuffer;
        const gain2 = offlineCtx.createGain();

        gain2.gain.setValueAtTime(0, 0);
        if (fadeCurveTypeRef.current === "equal-power") {
          gain2.gain.setValueAtTime(0, fadeStart);
          gain2.gain.setValueCurveAtTime(equalPowerFadeIn, fadeStart, C);
        } else {
          gain2.gain.setValueAtTime(0, fadeStart);
          gain2.gain.linearRampToValueAtTime(1, L);
        }

        src2.connect(gain2);
        gain2.connect(offlineCtx.destination);
        src2.start(fadeStart, startTime, C);
      } else {
        const src = offlineCtx.createBufferSource();
        src.buffer = audioBuffer;
        src.connect(offlineCtx.destination);
        src.start(0, startTime, D);
      }

      const renderedBuffer = await offlineCtx.startRendering();
      setExportProgress(25);

      let outputBlob: Blob;
      let downloadName: string;

      if (exportFormat === "mp3") {
        setExportStatusText(`正在編碼 MP3 (${mp3Bitrate}kbps)...`);
        outputBlob = await encodeMp3FromBuffer(
          renderedBuffer,
          mp3Bitrate,
          (pct) => {
            const mapped = 25 + Math.round(pct * 0.75);
            setExportProgress(mapped);
            setExportStatusText(`正在編碼 MP3 (${mp3Bitrate}kbps) · ${pct}%`);
          }
        );
        downloadName = `${loadedFileBaseNameRef.current}_seamless_loop_${mp3Bitrate}k.mp3`;
      } else {
        setExportStatusText("正在封裝 16-bit PCM WAV...");
        outputBlob = encodeWav16Bit(renderedBuffer);
        setExportProgress(100);
        downloadName = `${loadedFileBaseNameRef.current}_seamless_loop.wav`;
      }

      const url = URL.createObjectURL(outputBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 3000);

      showToast(
        `已成功烘焙並下載「${downloadName}」（${(outputBlob.size / (1024 * 1024)).toFixed(2)} MB）！`,
        "success"
      );
    } catch (err) {
      console.error("音訊離線烘焙匯出失敗:", err);
      showToast(
        `離線烘焙 ${exportFormat.toUpperCase()} 時發生錯誤，請確認音檔長度或瀏覽器記憶體是否足夠。`,
        "error"
      );
    } finally {
      setIsExporting(false);
      setExportProgress(0);
      setExportStatusText("");
    }
  }, [
    exportFormat,
    getClampedCrossfade,
    getEffectiveEnd,
    getEffectiveStart,
    isExporting,
    mp3Bitrate,
    showToast,
  ]);

  // ==========================================
  // 互動控制事件處理
  // ==========================================
  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void loadAudioFile(file);
    }
    e.target.value = "";
  };

  const handlePlayPause = useCallback(() => {
    if (!audioBufferRef.current) return;
    if (isPlayingRef.current) {
      pausePlayback();
    } else {
      startPlayback(pausedBufferOffsetRef.current);
    }
  }, [pausePlayback, startPlayback]);

  const handleJumpSeam = useCallback(() => {
    if (!audioBufferRef.current) return;
    const effStart = getEffectiveStart();
    const effEnd = getEffectiveEnd();
    const cf = getClampedCrossfade();
    const seamStart = effEnd - cf;
    const target = Math.max(effStart, seamStart - 5.0);
    startPlayback(target);
  }, [getClampedCrossfade, getEffectiveEnd, getEffectiveStart, startPlayback]);

  const handleSkipSeconds = useCallback(
    (deltaSec: number) => {
      if (!audioBufferRef.current) return;
      const current = getCurrentPrimaryBufferTime();
      seekTo(current + deltaSec);
    },
    [getCurrentPrimaryBufferTime, seekTo]
  );

  const handleVolumeChange = (val: number) => {
    volumeRef.current = val;
    setVolume(val);
    if (masterGainRef.current && audioCtxRef.current) {
      masterGainRef.current.gain.setTargetAtTime(
        val,
        audioCtxRef.current.currentTime,
        0.015
      );
    }
  };

  const handleCrossfadeChange = (val: number) => {
    userCrossfadeSecRef.current = val;
    setUserCrossfadeSec(val);
  };

  const handleCurveChange = (curve: FadeCurveType) => {
    fadeCurveTypeRef.current = curve;
    setFadeCurveType(curve);
  };

  const handleAutoTrimChange = (checked: boolean) => {
    autoTrimEnabledRef.current = checked;
    setAutoTrimEnabled(checked);

    const buf = audioBufferRef.current;
    if (buf) {
      const nextStart = checked ? detectedStartSecRef.current : 0;
      const nextEnd = checked ? detectedEndSecRef.current : buf.duration;
      trimStartSecRef.current = nextStart;
      trimEndSecRef.current = nextEnd;
      setTrimStartSec(nextStart);
      setTrimEndSec(nextEnd);
    }
  };

  // 手動設定起點 / 終點（使用當前播放頭位置）
  const handleSetTrimStart = useCallback(() => {
    const buf = audioBufferRef.current;
    if (!buf) return;
    const current = getCurrentPrimaryBufferTime();
    const maxStart = Math.max(0, trimEndSecRef.current - MIN_SELECTION_SEC);
    const nextStart = Math.max(0, Math.min(current, maxStart));
    trimStartSecRef.current = nextStart;
    setTrimStartSec(nextStart);
    showToast(`已將起點設為 ${formatTime(nextStart, true)}`, "info");
  }, [getCurrentPrimaryBufferTime, showToast]);

  const handleSetTrimEnd = useCallback(() => {
    const buf = audioBufferRef.current;
    if (!buf) return;
    const current = getCurrentPrimaryBufferTime();
    const minEnd = Math.min(
      buf.duration,
      trimStartSecRef.current + MIN_SELECTION_SEC
    );
    const nextEnd = Math.max(minEnd, Math.min(current, buf.duration));
    trimEndSecRef.current = nextEnd;
    setTrimEndSec(nextEnd);
    showToast(`已將終點設為 ${formatTime(nextEnd, true)}`, "info");
  }, [getCurrentPrimaryBufferTime, showToast]);

  // 實際裁剪保留選區（Trim AudioBuffer，支援 Undo）
  const handleTrimBuffer = useCallback(() => {
    const buf = audioBufferRef.current;
    if (!buf) return;

    const startSec = getEffectiveStart();
    const endSec = getEffectiveEnd();
    if (endSec - startSec < MIN_SELECTION_SEC) {
      showToast("選取區間過短，無法進行裁剪。", "error");
      return;
    }

    const sampleRate = buf.sampleRate;
    const startFrame = Math.max(0, Math.floor(startSec * sampleRate));
    const endFrame = Math.min(buf.length, Math.ceil(endSec * sampleRate));
    const frameCount = endFrame - startFrame;

    if (frameCount <= 0 || (startFrame === 0 && endFrame === buf.length)) {
      showToast("目前選取範圍已是完整音訊，無需裁剪。", "info");
      return;
    }

    const wasPlaying = isPlayingRef.current;
    if (wasPlaying) {
      clearAllVoices();
      isPlayingRef.current = false;
      setIsPlaying(false);
    }

    // 儲存復原快照
    undoStackRef.current.push({
      buffer: buf,
      detectedStartSec: detectedStartSecRef.current,
      detectedEndSec: detectedEndSecRef.current,
      trimStartSec: startSec,
      trimEndSec: endSec,
    });
    setUndoCount(undoStackRef.current.length);

    const ctx = ensureAudioContext();
    const trimmed = ctx.createBuffer(
      buf.numberOfChannels,
      frameCount,
      sampleRate
    );
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const srcData = buf.getChannelData(c);
      const dstData = trimmed.getChannelData(c);
      dstData.set(srcData.subarray(startFrame, endFrame));
    }

    applyDecodedBuffer(trimmed, fileName, loadedFileBaseNameRef.current, {
      clearUndo: false,
      customTrim: { startSec: 0, endSec: trimmed.duration },
    });

    if (wasPlaying) {
      startPlayback(0);
    }

    showToast(
      `已裁剪保留選區（長度 ${formatTime(trimmed.duration, true)}），可點擊「復原」還原至裁切前狀態。`,
      "success"
    );
  }, [
    applyDecodedBuffer,
    clearAllVoices,
    ensureAudioContext,
    fileName,
    getEffectiveEnd,
    getEffectiveStart,
    showToast,
    startPlayback,
  ]);

  // 復原裁剪（Undo）
  const handleUndoTrim = useCallback(() => {
    const snapshot = undoStackRef.current.pop();
    if (!snapshot) return;
    setUndoCount(undoStackRef.current.length);

    const wasPlaying = isPlayingRef.current;
    if (wasPlaying) {
      clearAllVoices();
      isPlayingRef.current = false;
      setIsPlaying(false);
    }

    applyDecodedBuffer(
      snapshot.buffer,
      fileName,
      loadedFileBaseNameRef.current,
      {
        clearUndo: false,
        customTrim: {
          startSec: snapshot.trimStartSec,
          endSec: snapshot.trimEndSec,
        },
      }
    );

    if (wasPlaying) {
      startPlayback(snapshot.trimStartSec);
    }

    showToast("已復原至裁切前的音訊狀態。", "info");
  }, [
    applyDecodedBuffer,
    clearAllVoices,
    fileName,
    showToast,
    startPlayback,
  ]);

  // 波形裁切拉桿拖曳事件（不影響空白處點擊跳轉）
  const updateTrimFromClientX = useCallback(
    (handle: "start" | "end", clientX: number) => {
      const buffer = audioBufferRef.current;
      const container = waveformContainerRef.current;
      if (!buffer || !container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const sec = ratio * buffer.duration;

      if (handle === "start") {
        const clamped = Math.max(
          0,
          Math.min(sec, trimEndSecRef.current - MIN_SELECTION_SEC)
        );
        trimStartSecRef.current = clamped;
        setTrimStartSec(clamped);
      } else {
        const clamped = Math.max(
          trimStartSecRef.current + MIN_SELECTION_SEC,
          Math.min(sec, buffer.duration)
        );
        trimEndSecRef.current = clamped;
        setTrimEndSec(clamped);
      }
    },
    []
  );

  const handleTrimHandlePointerDown = (
    handle: "start" | "end",
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    draggingHandleRef.current = handle;
    justDraggedHandleRef.current = true;
    setDraggingHandle(handle);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleTrimHandlePointerMove = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    const handle = draggingHandleRef.current;
    if (!handle) return;
    e.stopPropagation();
    updateTrimFromClientX(handle, e.clientX);
  };

  const handleTrimHandlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandleRef.current) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    draggingHandleRef.current = null;
    setDraggingHandle(null);
    setTimeout(() => {
      justDraggedHandleRef.current = false;
    }, 0);
  };

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (justDraggedHandleRef.current || draggingHandleRef.current) return;
    const buffer = audioBufferRef.current;
    const container = waveformContainerRef.current;
    if (!buffer || !container) return;
    const rect = container.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width)
    );
    seekTo(ratio * buffer.duration);
  };

  // ==========================================
  // 參數變動即時同步（正在播放時立即重新排程並重繪波形）
  // ==========================================
  useEffect(() => {
    userCrossfadeSecRef.current = userCrossfadeSec;
    fadeCurveTypeRef.current = fadeCurveType;
    autoTrimEnabledRef.current = autoTrimEnabled;
    trimStartSecRef.current = trimStartSec;
    trimEndSecRef.current = trimEndSec;

    if (!audioBufferRef.current) return;
    if (suppressLiveSyncRef.current) {
      suppressLiveSyncRef.current = false;
      drawWaveform();
      return;
    }

    if (isPlayingRef.current) {
      startPlayback(getCurrentPrimaryBufferTime());
    } else {
      const curEffStart = getEffectiveStart();
      const curEffEnd = getEffectiveEnd();
      pausedBufferOffsetRef.current = Math.max(
        curEffStart,
        Math.min(pausedBufferOffsetRef.current, curEffEnd)
      );
      updateCurrentTimeDom(pausedBufferOffsetRef.current);
    }
    drawWaveform();
  }, [
    userCrossfadeSec,
    fadeCurveType,
    autoTrimEnabled,
    trimStartSec,
    trimEndSec,
    drawWaveform,
    getCurrentPrimaryBufferTime,
    getEffectiveEnd,
    getEffectiveStart,
    startPlayback,
    updateCurrentTimeDom,
  ]);

  // ==========================================
  // 全域事件：Drag & Drop、Space 快捷鍵、ResizeObserver、卸載清理
  // ==========================================
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      globalDragCounterRef.current += 1;
      setIsGlobalDragging(true);
    };

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
    };

    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      globalDragCounterRef.current = Math.max(
        0,
        globalDragCounterRef.current - 1
      );
      if (globalDragCounterRef.current === 0) {
        setIsGlobalDragging(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      globalDragCounterRef.current = 0;
      setIsGlobalDragging(false);
      setIsDropZoneHover(false);

      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        void loadAudioFile(files[0]);
      }
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);

    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [loadAudioFile]);

  // 空白鍵 (Space) 播放 / 暫停快捷鍵
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && audioBufferRef.current) {
        const tag = document.activeElement
          ? document.activeElement.tagName
          : "";
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "BUTTON") {
          e.preventDefault();
          handlePlayPause();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePlayPause]);

  // 容器尺寸監聽，維持 HiDPI Canvas 清晰
  useEffect(() => {
    const container = waveformContainerRef.current;
    if (!container) return;
    resizeCanvas();

    const observer = new ResizeObserver(() => {
      resizeCanvas();
    });
    observer.observe(container);
    window.addEventListener("resize", resizeCanvas);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resizeCanvas);
    };
  }, [resizeCanvas]);

  // 元件卸載時釋放 AudioContext 與所有節點
  useEffect(() => {
    return () => {
      clearAllVoices();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, [clearAllVoices]);

  // ==========================================
  // 衍生顯示數值
  // ==========================================
  const effStart = audioMeta
    ? Math.max(0, Math.min(trimStartSec, audioMeta.duration))
    : 0;
  const effEnd = audioMeta
    ? Math.max(
        effStart + 0.05,
        Math.min(
          trimEndSec > 0 ? trimEndSec : audioMeta.duration,
          audioMeta.duration
        )
      )
    : 0;
  const effDur = audioMeta ? Math.max(0.1, effEnd - effStart) : 0;
  const startPct =
    audioMeta && audioMeta.duration > 0
      ? (effStart / audioMeta.duration) * 100
      : 0;
  const endPct =
    audioMeta && audioMeta.duration > 0
      ? (effEnd / audioMeta.duration) * 100
      : 100;
  const maxCrossfade = audioMeta
    ? Math.min(10, Math.floor(effDur * 0.4 * 10) / 10)
    : 10;
  const clampedCrossfade = Math.max(
    0,
    Math.min(userCrossfadeSec, maxCrossfade)
  );

  const trimmedHeadMs = audioMeta
    ? Math.round(audioMeta.detectedStartSec * 1000)
    : 0;
  const trimmedTailMs = audioMeta
    ? Math.round((audioMeta.duration - audioMeta.detectedEndSec) * 1000)
    : 0;

  const bakedDur = audioMeta ? Math.max(0.05, effDur - clampedCrossfade) : 0;
  const estimatedMB = audioMeta
    ? exportFormat === "wav"
      ? (44 +
          Math.round(bakedDur * audioMeta.sampleRate) *
            audioMeta.numberOfChannels *
            2) /
        (1024 * 1024)
      : (bakedDur * ((mp3Bitrate * 1000) / 8) + 4096) / (1024 * 1024)
    : 0;

  const isSelectionCropped =
    !!audioMeta && (effStart > 0.01 || effEnd < audioMeta.duration - 0.01);

  const controlsDisabled = !hasAudio || isDecoding;

  return (
    <ToolShell
      category="音頻"
      title="無縫循環音頻工具"
      description="Web Audio API 雙軌排程交叉淡入淡出試聽、互動波形手動裁切與 OfflineAudioContext WAV / MP3 離線烘焙。"
      headerRight={
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {hasAudio && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 px-3 py-1.5 font-medium text-[#86EFAC] transition-colors hover:bg-[#22C55E]/20"
            >
              <Upload className="h-3.5 w-3.5" />
              更換音檔
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#27272A] bg-[#18181B] px-3 py-1 text-[#A1A1AA]">
            <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
            純本地處理・不改原檔
          </span>
        </div>
      }
    >
      {/* 自訂極簡深色滑桿與呼吸燈動畫 */}
      <style>{`
        .shark-range {
          -webkit-appearance: none;
          appearance: none;
          background: transparent;
          cursor: pointer;
        }
        .shark-range::-webkit-slider-runnable-track {
          height: 6px;
          border-radius: 9999px;
          background: #27272A;
        }
        .shark-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          height: 16px;
          width: 16px;
          border-radius: 9999px;
          background: #22C55E;
          border: 2px solid #09090B;
          box-shadow: 0 0 8px rgba(34, 197, 94, 0.45);
          margin-top: -5px;
          transition: transform 0.15s ease, background-color 0.15s ease;
        }
        .shark-range::-webkit-slider-thumb:hover {
          transform: scale(1.15);
          background: #4ADE80;
        }
        .shark-range:disabled::-webkit-slider-thumb {
          background: #52525B;
          box-shadow: none;
          cursor: not-allowed;
        }
        @keyframes sharkPulseGlow {
          0%, 100% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.55); }
          50% { box-shadow: 0 0 12px 3px rgba(245, 158, 11, 0.5); }
        }
        .shark-crossfade-badge {
          animation: sharkPulseGlow 1.2s infinite ease-in-out;
        }
      `}</style>

      {/* 獨立檔案選取器 */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.wav,audio/mpeg,audio/wav,audio/*"
        onChange={handleFileInputChange}
        className="sr-only"
      />

      {/* 全視窗拖曳提示遮罩 */}
      {isGlobalDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/90 p-6 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-xl border-2 border-dashed border-[#22C55E] bg-[#111113]/95 p-10 text-center shadow-2xl">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#22C55E]/15 text-[#22C55E]">
              <Upload className="h-7 w-7" />
            </div>
            <p className="text-lg font-bold text-[#FAFAFA]">
              放開滑鼠即可匯入音訊檔案
            </p>
            <p className="mt-2 text-sm text-[#A1A1AA]">
              純前端本地解碼，不會上傳或修改你的原檔
            </p>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {/* 訊息提示橫幅 */}
        {toast && (
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm font-medium transition-all ${
              toast.type === "error"
                ? "border-red-500/40 bg-red-500/10 text-red-200"
                : toast.type === "success"
                  ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC]"
                  : "border-[#27272A] bg-[#18181B] text-[#E4E4E7]"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  toast.type === "error"
                    ? "bg-red-400"
                    : toast.type === "success"
                      ? "bg-[#22C55E]"
                      : "bg-[#A1A1AA]"
                }`}
              />
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="shrink-0 cursor-pointer rounded-md p-1 opacity-75 transition-opacity hover:bg-white/5 hover:opacity-100"
              aria-label="關閉提示"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* 1. 檔案拖曳與選取區 */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDropZoneHover(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDropZoneHover(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            globalDragCounterRef.current = 0;
            setIsGlobalDragging(false);
            setIsDropZoneHover(false);
            const files = e.dataTransfer?.files;
            if (files && files.length > 0) {
              void loadAudioFile(files[0]);
            }
          }}
          className={`relative rounded-lg border-2 border-dashed bg-[#111113] p-5 transition-colors ${
            isDropZoneHover
              ? "border-[#22C55E] bg-[#18181B]"
              : "border-[#27272A] hover:border-[#3F3F46]"
          }`}
        >
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
            <div className="flex items-center gap-4 text-center md:text-left">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#27272A] bg-[#09090B] text-[#22C55E]">
                <Music className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#FAFAFA] sm:text-base">
                  {fileName}
                </p>
                <p className="mt-0.5 font-mono text-xs text-[#A1A1AA]">
                  {fileStatus}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#22C55E] px-4 py-2 text-xs font-bold text-[#052E16] transition-colors hover:bg-[#16A34A] active:scale-[0.98] sm:text-sm"
              >
                <Upload className="h-4 w-4" />
                選擇音訊檔案
              </button>

              <button
                type="button"
                onClick={() => void loadDemoAudio()}
                disabled={isDecoding}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-xs font-medium text-[#E4E4E7] transition-colors hover:border-[#52525B] hover:bg-[#27272A]/60 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98] sm:text-sm"
              >
                <Sparkles className="h-4 w-4 text-[#22C55E]" />
                載入測試範例音訊
              </button>
            </div>
          </div>

          {/* 讀取與解碼進度條 */}
          {isDecoding && (
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between text-xs text-[#86EFAC]">
                <span>{decodingStatusText}</span>
                <span className="font-mono">Decoding</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
                <div className="h-full w-2/3 animate-pulse rounded-full bg-[#22C55E]" />
              </div>
            </div>
          )}
        </section>

        {/* 2. 互動式波形畫布卡片 */}
        <section className="rounded-lg border border-[#27272A] bg-[#111113] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
                互動波形檢視器
              </span>
              <span
                ref={crossfadeIndicatorRef}
                className="shark-crossfade-badge hidden items-center gap-1.5 rounded-full border border-[#22C55E]/50 bg-[#22C55E]/15 px-2.5 py-0.5 text-xs font-semibold text-[#86EFAC]"
              >
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                交叉銜接中
              </span>
            </div>

            <div className="flex items-center gap-3 font-mono text-xs">
              <div className="text-[#D4D4D8]">
                <span
                  ref={currentTimeDisplayRef}
                  className="font-semibold text-[#22C55E]"
                >
                  00:00.0
                </span>
                <span className="mx-1 text-[#71717A]">/</span>
                <span className="text-[#A1A1AA]">
                  {audioMeta ? formatTime(audioMeta.duration) : "00:00.0"}
                </span>
              </div>
              <div className="rounded-md border border-[#27272A] bg-[#09090B] px-2.5 py-1 text-[#A1A1AA]">
                循環次數：
                <span className="font-bold text-[#FAFAFA]">{loopCount}</span>
              </div>
            </div>
          </div>

          {/* Canvas 容器與雙向裁切拉桿 */}
          <div
            ref={waveformContainerRef}
            onClick={handleWaveformClick}
            className="relative h-40 w-full cursor-pointer select-none overflow-hidden rounded-md border border-[#27272A] bg-[#09090B] sm:h-48"
          >
            <canvas ref={waveformCanvasRef} className="block h-full w-full" />

            {/* 左側起點裁切拉桿 (Start Handle) */}
            {hasAudio && audioMeta && (
              <>
                <div
                  role="slider"
                  aria-label="裁切起點"
                  aria-valuemin={0}
                  aria-valuemax={Number(audioMeta.duration.toFixed(2))}
                  aria-valuenow={Number(effStart.toFixed(2))}
                  tabIndex={0}
                  style={{ left: `${startPct}%` }}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => handleTrimHandlePointerDown("start", e)}
                  onPointerMove={handleTrimHandlePointerMove}
                  onPointerUp={handleTrimHandlePointerUp}
                  onPointerCancel={handleTrimHandlePointerUp}
                  className="group absolute inset-y-0 z-20 -ml-2.5 flex w-5 cursor-ew-resize touch-none items-start justify-center"
                  title={`拖曳調整起點（${formatTime(effStart, true)}）`}
                >
                  <div
                    className={`h-full w-[2px] transition-colors ${
                      draggingHandle === "start"
                        ? "bg-[#4ADE80] shadow-[0_0_10px_rgba(74,222,128,0.85)]"
                        : "bg-[#22C55E] group-hover:bg-[#4ADE80]"
                    }`}
                  />
                  <div
                    className={`absolute top-0 left-1/2 -translate-x-1/2 rounded-b px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[#052E16] shadow transition-transform ${
                      draggingHandle === "start"
                        ? "scale-110 bg-[#4ADE80]"
                        : "bg-[#22C55E] group-hover:bg-[#4ADE80]"
                    }`}
                  >
                    IN
                  </div>
                </div>

                {/* 右側終點裁切拉桿 (End Handle) */}
                <div
                  role="slider"
                  aria-label="裁切終點"
                  aria-valuemin={0}
                  aria-valuemax={Number(audioMeta.duration.toFixed(2))}
                  aria-valuenow={Number(effEnd.toFixed(2))}
                  tabIndex={0}
                  style={{ left: `${endPct}%` }}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => handleTrimHandlePointerDown("end", e)}
                  onPointerMove={handleTrimHandlePointerMove}
                  onPointerUp={handleTrimHandlePointerUp}
                  onPointerCancel={handleTrimHandlePointerUp}
                  className="group absolute inset-y-0 z-20 -ml-2.5 flex w-5 cursor-ew-resize touch-none items-start justify-center"
                  title={`拖曳調整終點（${formatTime(effEnd, true)}）`}
                >
                  <div
                    className={`h-full w-[2px] transition-colors ${
                      draggingHandle === "end"
                        ? "bg-[#4ADE80] shadow-[0_0_10px_rgba(74,222,128,0.85)]"
                        : "bg-[#22C55E] group-hover:bg-[#4ADE80]"
                    }`}
                  />
                  <div
                    className={`absolute top-0 left-1/2 -translate-x-1/2 rounded-b px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[#052E16] shadow transition-transform ${
                      draggingHandle === "end"
                        ? "scale-110 bg-[#4ADE80]"
                        : "bg-[#22C55E] group-hover:bg-[#4ADE80]"
                    }`}
                  >
                    OUT
                  </div>
                </div>
              </>
            )}

            {!hasAudio && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center text-[#71717A]">
                <AudioWaveform className="mb-2 h-8 w-8 opacity-40" />
                <span className="text-xs sm:text-sm">
                  載入音訊後將顯示完整波形，點擊任意位置即可跳轉進度，拖曳左右綠桿可裁切區間
                </span>
              </div>
            )}
          </div>

          {/* 手動裁切時間顯示與操作按鈕列 */}
          <div className="mt-3 flex flex-col gap-2.5 rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
              <span className="text-[#A1A1AA]">
                起點：
                <span className="font-semibold text-[#86EFAC]">
                  {audioMeta ? formatTime(effStart, true) : "--:--.--"}
                </span>
              </span>
              <span className="text-[#A1A1AA]">
                終點：
                <span className="font-semibold text-[#86EFAC]">
                  {audioMeta ? formatTime(effEnd, true) : "--:--.--"}
                </span>
              </span>
              <span className="text-[#A1A1AA]">
                選區長度：
                <span className="font-semibold text-[#FAFAFA]">
                  {audioMeta ? formatTime(effDur, true) : "--:--.--"}
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={controlsDisabled}
                onClick={handleSetTrimStart}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-xs font-medium text-[#E4E4E7] transition-colors hover:border-[#22C55E]/50 hover:text-[#86EFAC] disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
                title="將目前播放頭位置設為裁切起點"
              >
                <ArrowRightToLine className="h-3.5 w-3.5 text-[#22C55E]" />
                設為起點
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={handleSetTrimEnd}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-xs font-medium text-[#E4E4E7] transition-colors hover:border-[#22C55E]/50 hover:text-[#86EFAC] disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
                title="將目前播放頭位置設為裁切終點"
              >
                <ArrowLeftToLine className="h-3.5 w-3.5 text-[#22C55E]" />
                設為終點
              </button>

              <button
                type="button"
                disabled={controlsDisabled || !isSelectionCropped}
                onClick={handleTrimBuffer}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/15 px-3 py-1.5 text-xs font-semibold text-[#86EFAC] transition-colors hover:bg-[#22C55E]/25 disabled:cursor-not-allowed disabled:border-[#27272A] disabled:bg-[#18181B] disabled:text-[#71717A] active:scale-[0.98]"
                title="將 AudioBuffer 實際裁剪為選取片段"
              >
                <Scissors className="h-3.5 w-3.5" />
                裁剪保留選區（Trim）
              </button>

              <button
                type="button"
                disabled={controlsDisabled || undoCount === 0}
                onClick={handleUndoTrim}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-xs font-medium text-[#E4E4E7] transition-colors hover:border-[#52525B] hover:bg-[#27272A]/60 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
                title="還原至裁切前的音訊"
              >
                <Undo2 className="h-3.5 w-3.5" />
                復原（Undo）
                {undoCount > 0 && (
                  <span className="rounded bg-[#27272A] px-1 font-mono text-[10px] text-[#A1A1AA]">
                    {undoCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* 圖例說明 */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A1A1AA]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-[#52525B] bg-[#3F3F46]/60" />
                裁切區間外 / 已略過靜音
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-[#22C55E]/60 bg-[#22C55E]/25" />
                Crossfade 重疊區間
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-0.5 bg-[#22C55E]" />
                主播放頭 / 裁切拉桿
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-0.5 bg-[#F59E0B]" />
                淡出軌播放頭
              </span>
            </div>
            <span className="text-[#71717A]">
              提示：拖曳 IN / OUT 綠桿裁切，點擊空白波形即時跳轉
            </span>
          </div>
        </section>

        {/* 3. 播放控制列 */}
        <section className="rounded-lg border border-[#27272A] bg-[#111113] p-4 sm:p-5">
          <div className="flex flex-col items-center justify-between gap-4 lg:flex-row">
            <div className="flex w-full flex-wrap items-center justify-center gap-2.5 lg:w-auto lg:justify-start">
              <button
                type="button"
                disabled={controlsDisabled}
                onClick={handlePlayPause}
                className="inline-flex min-w-[116px] cursor-pointer items-center justify-center gap-2 rounded-md bg-[#22C55E] px-5 py-2.5 text-sm font-bold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:bg-[#27272A] disabled:text-[#71717A] active:scale-[0.98]"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
                <span>{isPlaying ? "暫停" : "播放"}</span>
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() => stopPlayback(true)}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2.5 text-sm font-medium text-[#E4E4E7] transition-colors hover:border-[#52525B] hover:bg-[#27272A]/60 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                停止重置
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() => handleSkipSeconds(-10)}
                className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-md border border-[#27272A] bg-[#18181B] px-3 py-2.5 font-mono text-xs font-semibold text-[#E4E4E7] transition-colors hover:border-[#52525B] hover:bg-[#27272A]/60 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
                title="倒退 10 秒"
              >
                <Rewind className="h-3.5 w-3.5 text-[#A1A1AA]" />
                -10s
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() => handleSkipSeconds(10)}
                className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-md border border-[#27272A] bg-[#18181B] px-3 py-2.5 font-mono text-xs font-semibold text-[#E4E4E7] transition-colors hover:border-[#52525B] hover:bg-[#27272A]/60 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
                title="快轉 10 秒"
              >
                +10s
                <FastForward className="h-3.5 w-3.5 text-[#A1A1AA]" />
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={handleJumpSeam}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 px-4 py-2.5 text-sm font-semibold text-[#86EFAC] transition-colors hover:bg-[#22C55E]/20 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
              >
                <SkipForward className="h-4 w-4 text-[#22C55E]" />
                跳至接縫前 5 秒試聽
              </button>
            </div>

            {/* 音量控制 */}
            <div className="flex w-full items-center gap-3 rounded-md border border-[#27272A] bg-[#09090B] px-3.5 py-2 lg:w-52">
              <Volume2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                className="shark-range w-full"
                aria-label="音量控制"
              />
              <span className="w-9 text-right font-mono text-xs text-[#D4D4D8]">
                {Math.round(volume * 100)}%
              </span>
            </div>
          </div>
        </section>

        {/* 4. DSP 引擎設定面板 */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Crossfade 與曲線設定 */}
          <div className="space-y-5 rounded-lg border border-[#27272A] bg-[#111113] p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#FAFAFA]">
                  Crossfade 交叉淡入淡出時間
                </h2>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  調整頭尾重疊秒數，播放中變動將即時套用並重繪波形
                </p>
              </div>
              <span className="shrink-0 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 px-3 py-1 font-mono text-sm font-bold text-[#22C55E]">
                {clampedCrossfade.toFixed(1)} 秒
              </span>
            </div>

            <div>
              <input
                type="range"
                min={0}
                max={maxCrossfade}
                step={0.1}
                value={clampedCrossfade}
                onChange={(e) =>
                  handleCrossfadeChange(parseFloat(e.target.value))
                }
                className="shark-range w-full"
                aria-label="Crossfade 秒數"
              />
              <div className="mt-1.5 flex justify-between font-mono text-[11px] text-[#71717A]">
                <span>0.0s (無淡化)</span>
                <span>
                  {audioMeta
                    ? `上限 ${maxCrossfade.toFixed(1)}s (有效長度 40%)`
                    : "上限 10.0s"}
                </span>
              </div>
            </div>

            <div className="border-t border-[#27272A] pt-3">
              <div className="mb-2.5 text-xs font-semibold text-[#D4D4D8]">
                淡入淡出音量曲線（Fade Curve）
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleCurveChange("equal-power")}
                  className={`cursor-pointer rounded-md border px-3 py-2.5 text-left transition-colors ${
                    fadeCurveType === "equal-power"
                      ? "border-[#22C55E]/60 bg-[#22C55E]/10"
                      : "border-[#27272A] bg-[#09090B] hover:border-[#52525B]"
                  }`}
                >
                  <div
                    className={`text-xs font-bold ${
                      fadeCurveType === "equal-power"
                        ? "text-[#86EFAC]"
                        : "text-[#E4E4E7]"
                    }`}
                  >
                    等功率曲線 (Equal-Power)
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#A1A1AA]">
                    sin/cos 計算，銜接處音量飽滿
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleCurveChange("linear")}
                  className={`cursor-pointer rounded-md border px-3 py-2.5 text-left transition-colors ${
                    fadeCurveType === "linear"
                      ? "border-[#22C55E]/60 bg-[#22C55E]/10"
                      : "border-[#27272A] bg-[#09090B] hover:border-[#52525B]"
                  }`}
                >
                  <div
                    className={`text-xs font-bold ${
                      fadeCurveType === "linear"
                        ? "text-[#86EFAC]"
                        : "text-[#E4E4E7]"
                    }`}
                  >
                    線性曲線 (Linear)
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#A1A1AA]">
                    等速線性淡出與淡入
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* 自動略過頭尾靜音設定 */}
          <div className="flex flex-col justify-between space-y-4 rounded-lg border border-[#27272A] bg-[#111113] p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-[#FAFAFA]">
                  自動略過頭尾靜音（Auto-Trim）
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                  自動偵測並跳過 MP3 編碼時產生的頭尾靜音填充（振幅 &lt;{" "}
                  <span className="font-mono">0.003</span>
                  ），避免循環銜接處出現空白停頓。
                </p>
              </div>

              <label className="relative mt-0.5 inline-flex shrink-0 cursor-pointer items-center">
                <input
                  type="checkbox"
                  checked={autoTrimEnabled}
                  onChange={(e) => handleAutoTrimChange(e.target.checked)}
                  className="peer sr-only"
                />
                <div className="h-6 w-11 rounded-full bg-[#27272A] transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:bg-[#FAFAFA] after:transition-all after:content-[''] peer-checked:bg-[#22C55E] peer-checked:after:translate-x-5" />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3.5">
                <div className="text-[11px] text-[#A1A1AA]">原始音檔長度</div>
                <div className="mt-1 font-mono text-base font-bold text-[#E4E4E7]">
                  {audioMeta ? formatTime(audioMeta.duration, true) : "--:--.--"}
                </div>
              </div>
              <div className="rounded-md border border-[#22C55E]/35 bg-[#09090B] p-3.5">
                <div className="text-[11px] text-[#86EFAC]">有效循環長度</div>
                <div className="mt-1 font-mono text-base font-bold text-[#22C55E]">
                  {audioMeta ? formatTime(effDur, true) : "--:--.--"}
                </div>
              </div>
            </div>

            <div className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 font-mono text-[11px] text-[#A1A1AA]">
              {!audioMeta
                ? "頭尾靜音偵測：尚未載入音檔"
                : autoTrimEnabled
                  ? `已略過開頭 ${trimmedHeadMs} ms、結尾 ${trimmedTailMs} ms 靜音（有效區間 ${formatTime(effStart, true)} – ${formatTime(effEnd, true)}）`
                  : `Auto-Trim 已關閉，將使用完整音檔（偵測到頭 ${trimmedHeadMs} ms / 尾 ${trimmedTailMs} ms 靜音）`}
            </div>
          </div>
        </section>

        {/* 5. 離線烘焙匯出 WAV / MP3 專區 */}
        <section className="rounded-lg border border-[#27272A] bg-[#111113] p-5">
          <div className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#FAFAFA] sm:text-base">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]">
                    <Download className="h-3.5 w-3.5" />
                  </span>
                  離線烘焙並匯出無縫音訊（WAV / MP3）
                </h2>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  透過{" "}
                  <span className="font-mono text-[#D4D4D8]">
                    OfflineAudioContext
                  </span>{" "}
                  將選取區間與 Crossfade 重疊段離線烘焙至單一音軌，支援無損{" "}
                  <span className="font-mono text-[#D4D4D8]">
                    16-bit PCM WAV
                  </span>{" "}
                  或輕量{" "}
                  <span className="font-mono text-[#D4D4D8]">
                    MP3 (320 / 192 kbps)
                  </span>{" "}
                  雙格式匯出。
                </p>
              </div>
            </div>

            {/* 匯出格式切換器 */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setExportFormat("wav")}
                className={`cursor-pointer rounded-md border px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  exportFormat === "wav"
                    ? "border-[#22C55E]/60 bg-[#22C55E]/10"
                    : "border-[#27272A] bg-[#09090B] hover:border-[#52525B]"
                }`}
              >
                <div
                  className={`font-mono text-xs font-bold ${
                    exportFormat === "wav" ? "text-[#86EFAC]" : "text-[#E4E4E7]"
                  }`}
                >
                  WAV (16-bit PCM)
                </div>
                <div className="mt-0.5 text-[11px] text-[#A1A1AA]">
                  無損採樣精準，最適合遊戲引擎無縫循環
                </div>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  setExportFormat("mp3");
                  setMp3Bitrate(320);
                }}
                className={`cursor-pointer rounded-md border px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  exportFormat === "mp3" && mp3Bitrate === 320
                    ? "border-[#22C55E]/60 bg-[#22C55E]/10"
                    : "border-[#27272A] bg-[#09090B] hover:border-[#52525B]"
                }`}
              >
                <div
                  className={`font-mono text-xs font-bold ${
                    exportFormat === "mp3" && mp3Bitrate === 320
                      ? "text-[#86EFAC]"
                      : "text-[#E4E4E7]"
                  }`}
                >
                  MP3 (320kbps)
                </div>
                <div className="mt-0.5 text-[11px] text-[#A1A1AA]">
                  高音質壓縮，兼顧音色與較小檔案體積
                </div>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  setExportFormat("mp3");
                  setMp3Bitrate(192);
                }}
                className={`cursor-pointer rounded-md border px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  exportFormat === "mp3" && mp3Bitrate === 192
                    ? "border-[#22C55E]/60 bg-[#22C55E]/10"
                    : "border-[#27272A] bg-[#09090B] hover:border-[#52525B]"
                }`}
              >
                <div
                  className={`font-mono text-xs font-bold ${
                    exportFormat === "mp3" && mp3Bitrate === 192
                      ? "text-[#86EFAC]"
                      : "text-[#E4E4E7]"
                  }`}
                >
                  MP3 (192kbps)
                </div>
                <div className="mt-0.5 text-[11px] text-[#A1A1AA]">
                  輕量壓縮，適合網頁背景音樂與快速分享
                </div>
              </button>
            </div>

            {/* 匯出預覽資訊 */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2.5">
                <div className="text-[11px] text-[#A1A1AA]">烘焙後長度</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#22C55E]">
                  {audioMeta ? formatTime(bakedDur, true) : "--:--.--"}
                </div>
              </div>
              <div className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2.5">
                <div className="text-[11px] text-[#A1A1AA]">輸出格式</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#E4E4E7]">
                  {exportFormat === "wav"
                    ? "16-bit WAV"
                    : `MP3 ${mp3Bitrate}kbps`}
                </div>
              </div>
              <div className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2.5">
                <div className="text-[11px] text-[#A1A1AA]">取樣率</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#E4E4E7]">
                  {audioMeta ? `${audioMeta.sampleRate} Hz` : "-- Hz"}
                </div>
              </div>
              <div className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2.5">
                <div className="text-[11px] text-[#A1A1AA]">預估大小</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#F59E0B]">
                  {audioMeta ? `${estimatedMB.toFixed(2)} MB` : "-- MB"}
                </div>
              </div>
            </div>

            {/* 離線烘焙與編碼進度條 */}
            {isExporting && (
              <div className="rounded-md border border-[#22C55E]/30 bg-[#09090B] p-3">
                <div className="mb-1.5 flex items-center justify-between text-xs text-[#86EFAC]">
                  <span>{exportStatusText || "正在處理音訊..."}</span>
                  <span className="font-mono font-bold">{exportProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
                  <div
                    className="h-full rounded-full bg-[#22C55E] transition-all duration-150"
                    style={{ width: `${exportProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* 下載按鈕與快捷鍵提示 */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={controlsDisabled || isExporting}
                onClick={() => void bakeAndExportAudio()}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-[#22C55E] px-5 py-2.5 text-sm font-bold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:bg-[#27272A] disabled:text-[#71717A] active:scale-[0.98] sm:w-auto"
              >
                {isExporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>
                  {isExporting
                    ? exportFormat === "mp3"
                      ? `正在編碼 MP3 (${exportProgress}%)...`
                      : "正在離線烘焙與編碼 WAV..."
                    : exportFormat === "mp3"
                      ? `烘焙並下載 MP3 (${mp3Bitrate}kbps)`
                      : "烘焙並下載無縫 WAV"}
                </span>
              </button>
              <span className="text-[11px] text-[#A1A1AA]">
                快捷鍵：
                <kbd className="mx-1 rounded border border-[#27272A] bg-[#09090B] px-1.5 py-0.5 font-mono text-[#E4E4E7]">
                  Space
                </kbd>
                播放 / 暫停
              </span>
            </div>
          </div>
        </section>
      </div>
    </ToolShell>
  );
}

export default AudioEditor;
