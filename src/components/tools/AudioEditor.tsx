"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  CheckCircle2,
  Combine,
  Download,
  FileAudio,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  X,
  AlertCircle,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

type CurveMode = "linear" | "equal-power";

interface AudioClip {
  id: string;
  name: string;
  buffer: AudioBuffer;
  history: AudioBuffer[];
}

interface NoticeState {
  type: "info" | "success" | "error";
  message: string;
}

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const MAX_UNDO_STEPS = 20;

function createAudioContext(): AudioContext {
  const win = window as WindowWithWebkitAudio;
  const Ctx = window.AudioContext || win.webkitAudioContext;
  if (!Ctx) {
    throw new Error("此瀏覽器不支援 Web Audio API。");
  }
  return new Ctx();
}

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function estimateWavSize(buffer: AudioBuffer): number {
  return 44 + buffer.length * buffer.numberOfChannels * 2;
}

function stripAudioExtension(filename: string): string {
  return filename.replace(/\.(wav|mp3|ogg|m4a|flac|aac|webm|opus)$/i, "");
}

function clampSample(sample: number): number {
  if (sample > 1) return 1;
  if (sample < -1) return -1;
  return sample;
}

function fadeInGain(t: number, curve: CurveMode): number {
  const clamped = Math.max(0, Math.min(1, t));
  return curve === "equal-power"
    ? Math.sin(clamped * Math.PI * 0.5)
    : clamped;
}

function fadeOutGain(t: number, curve: CurveMode): number {
  const clamped = Math.max(0, Math.min(1, t));
  return curve === "equal-power"
    ? Math.cos(clamped * Math.PI * 0.5)
    : 1 - clamped;
}

function synthesizeTestBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const durationSec = 4.0;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  // A4 (440Hz) harmonic arpeggio texture with smooth modulation for waveform inspection
  const notes = [440, 554.37, 659.25, 880];

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const step = Math.floor(t / 1.0) % notes.length;
    const localT = t % 1.0;
    const freq = notes[step];

    // Smooth per-beat envelope
    const attack = Math.min(1, localT / 0.04);
    const decay = Math.exp(-localT * 1.45);
    const env = attack * (0.35 + 0.65 * decay);

    // Fundamental + soft harmonics + subtle 440Hz drone
    const lead =
      Math.sin(2 * Math.PI * freq * t) * 0.48 +
      Math.sin(2 * Math.PI * freq * 2 * t) * 0.14 +
      Math.sin(2 * Math.PI * 440 * t) * 0.22;

    const lfo = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.5 * t);
    const panL = Math.cos(lfo * Math.PI * 0.25 + 0.2);
    const panR = Math.sin(lfo * Math.PI * 0.25 + 0.55);

    // Gentle edge de-click
    const edgeIn = Math.min(1, t / 0.015);
    const edgeOut = Math.min(1, (durationSec - t) / 0.015);
    const master = env * edgeIn * edgeOut * 0.85;

    left[i] = clampSample(lead * panL * master);
    right[i] = clampSample(lead * panR * master);
  }

  return buffer;
}

function trimAudioBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  startSec: number,
  endSec: number
): AudioBuffer {
  const sr = buffer.sampleRate;
  const startSample = Math.max(0, Math.min(buffer.length, Math.floor(startSec * sr)));
  const endSample = Math.max(startSample, Math.min(buffer.length, Math.ceil(endSec * sr)));
  const newLength = endSample - startSample;

  if (newLength <= 0) {
    throw new Error("選取區間長度必須大於 0。");
  }

  const out = ctx.createBuffer(buffer.numberOfChannels, newLength, sr);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    dst.set(src.subarray(startSample, endSample));
  }
  return out;
}

function cutAudioBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  startSec: number,
  endSec: number
): AudioBuffer {
  const sr = buffer.sampleRate;
  const startSample = Math.max(0, Math.min(buffer.length, Math.floor(startSec * sr)));
  const endSample = Math.max(startSample, Math.min(buffer.length, Math.ceil(endSec * sr)));
  const removed = endSample - startSample;
  const newLength = buffer.length - removed;

  if (removed <= 0) {
    throw new Error("請先選取要剪除的區間。");
  }
  if (newLength <= 0) {
    throw new Error("無法剪除整段音訊，至少須保留部分音訊。");
  }

  const out = ctx.createBuffer(buffer.numberOfChannels, newLength, sr);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    if (startSample > 0) {
      dst.set(src.subarray(0, startSample), 0);
    }
    if (endSample < buffer.length) {
      dst.set(src.subarray(endSample), startSample);
    }
  }
  return out;
}

function applyFadesToBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  fadeInSec: number,
  fadeOutSec: number,
  curve: CurveMode
): AudioBuffer {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const fadeInSamples = Math.min(len, Math.max(0, Math.round(fadeInSec * sr)));
  const fadeOutSamples = Math.min(len, Math.max(0, Math.round(fadeOutSec * sr)));

  const out = ctx.createBuffer(buffer.numberOfChannels, len, sr);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    dst.set(src);

    if (fadeInSamples > 0) {
      for (let i = 0; i < fadeInSamples; i++) {
        const t = i / fadeInSamples;
        dst[i] *= fadeInGain(t, curve);
      }
    }

    if (fadeOutSamples > 0) {
      const startIdx = len - fadeOutSamples;
      for (let i = 0; i < fadeOutSamples; i++) {
        const t = i / fadeOutSamples;
        dst[startIdx + i] *= fadeOutGain(t, curve);
      }
    }
  }
  return out;
}

async function resampleBuffer(
  buffer: AudioBuffer,
  targetSampleRate: number,
  targetChannels: number
): Promise<AudioBuffer> {
  if (
    buffer.sampleRate === targetSampleRate &&
    buffer.numberOfChannels === targetChannels
  ) {
    return buffer;
  }

  const targetLength = Math.max(
    1,
    Math.round(buffer.duration * targetSampleRate)
  );
  const offline = new OfflineAudioContext(
    targetChannels,
    targetLength,
    targetSampleRate
  );
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start(0);
  return offline.startRendering();
}

async function mergeAudioBuffers(
  ctx: AudioContext,
  buffers: AudioBuffer[],
  overlapSec: number,
  curve: CurveMode
): Promise<AudioBuffer> {
  if (buffers.length === 0) {
    throw new Error("沒有可合併的音軌。");
  }

  const targetSampleRate = buffers[0].sampleRate;
  const targetChannels = Math.max(
    ...buffers.map((b) => b.numberOfChannels)
  );

  const normalized = await Promise.all(
    buffers.map((b) => resampleBuffer(b, targetSampleRate, targetChannels))
  );

  const requestedOverlap = Math.max(0, Math.round(overlapSec * targetSampleRate));
  const overlaps: number[] = [];

  for (let i = 0; i < normalized.length - 1; i++) {
    const maxAllowed = Math.floor(
      Math.min(normalized[i].length, normalized[i + 1].length) / 2
    );
    overlaps.push(Math.min(requestedOverlap, maxAllowed));
  }

  const totalLength =
    normalized.reduce((acc, b) => acc + b.length, 0) -
    overlaps.reduce((acc, ov) => acc + ov, 0);

  if (totalLength <= 0) {
    throw new Error("合併後長度無效。");
  }

  const out = ctx.createBuffer(targetChannels, totalLength, targetSampleRate);

  for (let ch = 0; ch < targetChannels; ch++) {
    const dst = out.getChannelData(ch);
    let cursor = 0;

    for (let idx = 0; idx < normalized.length; idx++) {
      const src = normalized[idx].getChannelData(ch);
      const prevOverlap = idx > 0 ? overlaps[idx - 1] : 0;

      if (prevOverlap > 0) {
        const overlapStart = cursor - prevOverlap;
        for (let i = 0; i < prevOverlap; i++) {
          const t = i / prevOverlap;
          const gOut = fadeOutGain(t, curve);
          const gIn = fadeInGain(t, curve);
          dst[overlapStart + i] = clampSample(
            dst[overlapStart + i] * gOut + src[i] * gIn
          );
        }
        dst.set(src.subarray(prevOverlap), cursor);
        cursor += src.length - prevOverlap;
      } else {
        dst.set(src, cursor);
        cursor += src.length;
      }
    }
  }

  return out;
}

function applyHeadToTailSeam(
  ctx: AudioContext,
  buffer: AudioBuffer,
  overlapSec: number,
  curve: CurveMode
): AudioBuffer {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const maxAllowed = Math.floor(len / 2);
  const ov = Math.min(Math.max(0, Math.round(overlapSec * sr)), maxAllowed);

  if (ov <= 0) {
    throw new Error("頭尾銜接重疊時間必須大於 0 秒。");
  }

  const newLen = len - ov;
  if (newLen <= 0) {
    throw new Error("音訊長度不足以進行此長度的頭尾銜接。");
  }

  const out = ctx.createBuffer(buffer.numberOfChannels, newLen, sr);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    const tailStart = len - ov;

    for (let i = 0; i < ov; i++) {
      const t = i / ov;
      const gTailOut = fadeOutGain(t, curve);
      const gHeadIn = fadeInGain(t, curve);
      dst[i] = clampSample(src[tailStart + i] * gTailOut + src[i] * gHeadIn);
    }

    if (newLen > ov) {
      dst.set(src.subarray(ov, newLen), ov);
    }
  }

  return out;
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function encodeWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;

  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clampSample(channels[ch][i]);
      const int16 =
        sample < 0
          ? Math.round(sample * 0x8000)
          : Math.round(sample * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

interface CrossfadeCurveDiagramProps {
  mode: CurveMode;
}

function CrossfadeCurveDiagram({ mode }: CrossfadeCurveDiagramProps) {
  const width = 220;
  const height = 78;
  const padX = 12;
  const padY = 10;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const steps = 48;

  const { pathOut, pathIn, pathRms } = useMemo(() => {
    const outPts: string[] = [];
    const inPts: string[] = [];
    const rmsPts: string[] = [];

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const gOut = fadeOutGain(t, mode);
      const gIn = fadeInGain(t, mode);
      const rms = Math.sqrt(gOut * gOut + gIn * gIn);

      const x = padX + t * plotW;
      const yOut = padY + (1 - gOut) * plotH;
      const yIn = padY + (1 - gIn) * plotH;
      const yRms = padY + (1 - rms) * plotH;

      const cmd = i === 0 ? "M" : "L";
      outPts.push(`${cmd}${x.toFixed(1)},${yOut.toFixed(1)}`);
      inPts.push(`${cmd}${x.toFixed(1)},${yIn.toFixed(1)}`);
      rmsPts.push(`${cmd}${x.toFixed(1)},${yRms.toFixed(1)}`);
    }

    return {
      pathOut: outPts.join(" "),
      pathIn: inPts.join(" "),
      pathRms: rmsPts.join(" "),
    };
  }, [mode, plotH, plotW]);

  return (
    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
      <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
        <span>GAIN_CURVE // {mode === "equal-power" ? "SIN/COS" : "LINEAR"}</span>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />A OUT
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />B IN
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#71717A]" />RMS
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[78px] w-full"
        role="img"
        aria-label={
          mode === "equal-power"
            ? "Sin/Cos 等功率交叉淡化曲線圖"
            : "線性交叉淡化曲線圖"
        }
      >
        {/* Grid lines */}
        <line
          x1={padX}
          y1={padY}
          x2={width - padX}
          y2={padY}
          stroke="#27272A"
          strokeWidth="1"
        />
        <line
          x1={padX}
          y1={padY + plotH * 0.5}
          x2={width - padX}
          y2={padY + plotH * 0.5}
          stroke="#27272A"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="#27272A"
          strokeWidth="1"
        />
        <line
          x1={padX + plotW * 0.5}
          y1={padY}
          x2={padX + plotW * 0.5}
          y2={height - padY}
          stroke="#27272A"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* RMS Power reference */}
        <path
          d={pathRms}
          fill="none"
          stroke="#71717A"
          strokeWidth="1.25"
          strokeDasharray="2 3"
        />
        {/* Clip A Fade Out */}
        <path
          d={pathOut}
          fill="none"
          stroke="#F59E0B"
          strokeWidth="1.75"
        />
        {/* Clip B Fade In */}
        <path
          d={pathIn}
          fill="none"
          stroke="#22C55E"
          strokeWidth="1.75"
        />
      </svg>
    </div>
  );
}

export function AudioEditor() {
  const [clips, setClips] = useState<AudioClip[]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  // Selection & Playhead state
  const [selectionStart, setSelectionStart] = useState<number>(0);
  const [selectionEnd, setSelectionEnd] = useState<number>(0);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loopEnabled, setLoopEnabled] = useState<boolean>(false);

  // Fade controls
  const [fadeInSec, setFadeInSec] = useState<number>(0.3);
  const [fadeOutSec, setFadeOutSec] = useState<number>(0.3);
  const [fadeCurve, setFadeCurve] = useState<CurveMode>("equal-power");

  // Merge & Head-to-Tail Seam controls
  const [crossfadeCurve, setCrossfadeCurve] = useState<CurveMode>("equal-power");
  const [overlapSec, setOverlapSec] = useState<number>(0.5);

  // WAV Export
  const [exportFilename, setExportFilename] = useState<string>("edited_audio");

  // Refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);

  // Playback tracking refs
  const playbackRef = useRef<{
    ctxStartTime: number;
    offsetSec: number;
    rangeStart: number;
    rangeEnd: number;
    loop: boolean;
  }>({
    ctxStartTime: 0,
    offsetSec: 0,
    rangeStart: 0,
    rangeEnd: 0,
    loop: false,
  });

  // Pointer drag selection ref
  const dragRef = useRef<{
    active: boolean;
    anchorSec: number;
    startClientX: number;
    moved: boolean;
  }>({
    active: false,
    anchorSec: 0,
    startClientX: 0,
    moved: false,
  });

  const [canvasWidth, setCanvasWidth] = useState<number>(800);

  const activeClip = useMemo(
    () => clips.find((c) => c.id === activeClipId) ?? null,
    [clips, activeClipId]
  );

  const activeBuffer = activeClip?.buffer ?? null;
  const duration = activeBuffer?.duration ?? 0;

  const ensureAudioContext = useCallback(async (): Promise<AudioContext> => {
    if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
      audioCtxRef.current = createAudioContext();
    }
    if (audioCtxRef.current.state === "suspended") {
      await audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const stopPlaybackInternal = useCallback((resetPlayhead: boolean) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.onended = null;
      try {
        sourceNodeRef.current.stop();
      } catch {
        // Ignore if already stopped
      }
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    setIsPlaying(false);
    if (resetPlayhead) {
      setPlayheadSec(0);
    }
  }, []);

  // Cleanup AudioContext & RAF on unmount
  useEffect(() => {
    return () => {
      stopPlaybackInternal(false);
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, [stopPlaybackInternal]);

  // Observe canvas container resize for crisp HiDPI rendering
  useEffect(() => {
    const container = canvasContainerRef.current;
    if (!container) return;

    const updateWidth = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0) {
        setCanvasWidth(Math.floor(rect.width));
      }
    };
    updateWidth();

    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Sync export filename when active clip changes
  useEffect(() => {
    if (activeClip) {
      setExportFilename(stripAudioExtension(activeClip.name) || "edited_audio");
    }
  }, [activeClip]);

  // Precompute waveform peaks whenever activeBuffer or canvasWidth changes
  const waveformPeaks = useMemo(() => {
    if (!activeBuffer || canvasWidth <= 0) return null;
    const cols = Math.max(1, canvasWidth);
    const peaksMin = new Float32Array(cols);
    const peaksMax = new Float32Array(cols);
    const numCh = activeBuffer.numberOfChannels;
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < numCh; ch++) {
      channels.push(activeBuffer.getChannelData(ch));
    }

    const totalSamples = activeBuffer.length;
    const samplesPerCol = totalSamples / cols;

    for (let x = 0; x < cols; x++) {
      const start = Math.floor(x * samplesPerCol);
      const end = Math.min(totalSamples, Math.max(start + 1, Math.floor((x + 1) * samplesPerCol)));
      const step = Math.max(1, Math.floor((end - start) / 64));
      let minVal = 0;
      let maxVal = 0;

      for (let i = start; i < end; i += step) {
        let mixed = 0;
        for (let ch = 0; ch < numCh; ch++) {
          mixed += channels[ch][i];
        }
        mixed /= numCh;
        if (mixed < minVal) minVal = mixed;
        if (mixed > maxVal) maxVal = mixed;
      }

      peaksMin[x] = minVal;
      peaksMax[x] = maxVal;
    }

    return { peaksMin, peaksMax, cols };
  }, [activeBuffer, canvasWidth]);

  // Draw waveform canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;

    const dpr = window.devicePixelRatio || 1;
    const height = 208;
    const width = Math.max(1, canvasWidth);

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    ctx2d.save();
    ctx2d.scale(dpr, dpr);

    // Canvas background
    ctx2d.fillStyle = "#0C0C0E";
    ctx2d.fillRect(0, 0, width, height);

    const rulerHeight = 22;
    const waveTop = rulerHeight;
    const waveHeight = height - rulerHeight;
    const centerY = waveTop + waveHeight / 2;

    // Top ruler background
    ctx2d.fillStyle = "#111113";
    ctx2d.fillRect(0, 0, width, rulerHeight);
    ctx2d.strokeStyle = "#27272A";
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    ctx2d.moveTo(0, rulerHeight + 0.5);
    ctx2d.lineTo(width, rulerHeight + 0.5);
    ctx2d.stroke();

    // Horizontal center baseline
    ctx2d.strokeStyle = "#27272A";
    ctx2d.beginPath();
    ctx2d.moveTo(0, Math.round(centerY) + 0.5);
    ctx2d.lineTo(width, Math.round(centerY) + 0.5);
    ctx2d.stroke();

    if (!activeBuffer || !waveformPeaks || duration <= 0) {
      ctx2d.fillStyle = "#71717A";
      ctx2d.font = '12px "JetBrains Mono", monospace';
      ctx2d.textAlign = "center";
      ctx2d.fillText(
        "NO_AUDIO_BUFFER // 上傳音檔或點擊「產生測試音訊 (440Hz)」開始編輯",
        width / 2,
        centerY - 6
      );
      ctx2d.restore();
      return;
    }

    // Time grid ticks
    const targetTicks = Math.max(4, Math.min(12, Math.floor(width / 90)));
    const rawStep = duration / targetTicks;
    const niceSteps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const tickStep = niceSteps.find((s) => s >= rawStep) ?? Math.ceil(rawStep);

    ctx2d.font = '10px "JetBrains Mono", monospace';
    ctx2d.textAlign = "left";

    for (let t = 0; t <= duration + 0.0001; t += tickStep) {
      const x = Math.round((t / duration) * width) + 0.5;
      ctx2d.strokeStyle = "#1E1E22";
      ctx2d.beginPath();
      ctx2d.moveTo(x, waveTop);
      ctx2d.lineTo(x, height);
      ctx2d.stroke();

      ctx2d.strokeStyle = "#3F3F46";
      ctx2d.beginPath();
      ctx2d.moveTo(x, rulerHeight - 5);
      ctx2d.lineTo(x, rulerHeight);
      ctx2d.stroke();

      if (x < width - 48) {
        ctx2d.fillStyle = "#71717A";
        ctx2d.fillText(formatTime(t).slice(0, 7), x + 4, 14);
      }
    }

    const hasSelection = selectionEnd > selectionStart + 0.001;
    const selStartX = hasSelection ? (selectionStart / duration) * width : 0;
    const selEndX = hasSelection ? (selectionEnd / duration) * width : width;

    // Selection shaded region
    if (hasSelection) {
      ctx2d.fillStyle = "rgba(34, 197, 94, 0.13)";
      ctx2d.fillRect(selStartX, waveTop, Math.max(1, selEndX - selStartX), waveHeight);
    }

    // Fade-In visual indicator
    const clampedFadeIn = Math.min(duration, Math.max(0, fadeInSec));
    if (clampedFadeIn > 0) {
      const fadeInW = (clampedFadeIn / duration) * width;
      ctx2d.fillStyle = "rgba(245, 158, 11, 0.09)";
      ctx2d.beginPath();
      ctx2d.moveTo(0, waveTop);
      const segs = 24;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const g = fadeInGain(t, fadeCurve);
        const px = t * fadeInW;
        const py = waveTop + (1 - g) * (waveHeight * 0.5);
        ctx2d.lineTo(px, py);
      }
      ctx2d.lineTo(fadeInW, waveTop);
      ctx2d.closePath();
      ctx2d.fill();

      ctx2d.strokeStyle = "rgba(245, 158, 11, 0.65)";
      ctx2d.lineWidth = 1.25;
      ctx2d.beginPath();
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const g = fadeInGain(t, fadeCurve);
        const px = t * fadeInW;
        const py = waveTop + (1 - g) * (waveHeight * 0.5);
        if (i === 0) ctx2d.moveTo(px, py);
        else ctx2d.lineTo(px, py);
      }
      ctx2d.stroke();
    }

    // Fade-Out visual indicator
    const clampedFadeOut = Math.min(duration, Math.max(0, fadeOutSec));
    if (clampedFadeOut > 0) {
      const fadeOutW = (clampedFadeOut / duration) * width;
      const startX = width - fadeOutW;
      ctx2d.fillStyle = "rgba(245, 158, 11, 0.09)";
      ctx2d.beginPath();
      ctx2d.moveTo(startX, waveTop);
      const segs = 24;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const g = fadeOutGain(t, fadeCurve);
        const px = startX + t * fadeOutW;
        const py = waveTop + (1 - g) * (waveHeight * 0.5);
        ctx2d.lineTo(px, py);
      }
      ctx2d.lineTo(width, waveTop);
      ctx2d.closePath();
      ctx2d.fill();

      ctx2d.strokeStyle = "rgba(245, 158, 11, 0.65)";
      ctx2d.lineWidth = 1.25;
      ctx2d.beginPath();
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const g = fadeOutGain(t, fadeCurve);
        const px = startX + t * fadeOutW;
        const py = waveTop + (1 - g) * (waveHeight * 0.5);
        if (i === 0) ctx2d.moveTo(px, py);
        else ctx2d.lineTo(px, py);
      }
      ctx2d.stroke();
    }

    // Draw waveform bars
    const ampScale = (waveHeight * 0.44);
    const { peaksMin, peaksMax, cols } = waveformPeaks;

    for (let x = 0; x < cols; x++) {
      const yTop = centerY - peaksMax[x] * ampScale;
      const yBot = centerY - peaksMin[x] * ampScale;
      const barH = Math.max(1, yBot - yTop);

      const inSelection = !hasSelection || (x >= selStartX && x <= selEndX);
      ctx2d.fillStyle = inSelection ? "#22C55E" : "rgba(34, 197, 94, 0.34)";
      ctx2d.fillRect(x, yTop, 1, barH);
    }

    // Selection boundary lines
    if (hasSelection) {
      ctx2d.strokeStyle = "#22C55E";
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(Math.round(selStartX) + 0.5, waveTop);
      ctx2d.lineTo(Math.round(selStartX) + 0.5, height);
      ctx2d.moveTo(Math.round(selEndX) + 0.5, waveTop);
      ctx2d.lineTo(Math.round(selEndX) + 0.5, height);
      ctx2d.stroke();
    }

    // Playhead cursor
    const playheadX = Math.max(0, Math.min(width, (playheadSec / duration) * width));
    ctx2d.strokeStyle = "#FAFAFA";
    ctx2d.lineWidth = 1.5;
    ctx2d.beginPath();
    ctx2d.moveTo(playheadX, 0);
    ctx2d.lineTo(playheadX, height);
    ctx2d.stroke();

    // Playhead top marker
    ctx2d.fillStyle = "#FAFAFA";
    ctx2d.beginPath();
    ctx2d.moveTo(playheadX - 4, 0);
    ctx2d.lineTo(playheadX + 4, 0);
    ctx2d.lineTo(playheadX, 7);
    ctx2d.closePath();
    ctx2d.fill();

    ctx2d.restore();
  }, [
    activeBuffer,
    canvasWidth,
    duration,
    fadeCurve,
    fadeInSec,
    fadeOutSec,
    playheadSec,
    selectionEnd,
    selectionStart,
    waveformPeaks,
  ]);

  const startPlayback = useCallback(
    async (rangeStart: number, rangeEnd: number, startOffset: number) => {
      if (!activeBuffer) return;

      try {
        const ctx = await ensureAudioContext();
        stopPlaybackInternal(false);

        const safeStart = Math.max(0, Math.min(activeBuffer.duration, rangeStart));
        const safeEnd = Math.max(safeStart, Math.min(activeBuffer.duration, rangeEnd));
        const span = safeEnd - safeStart;
        if (span <= 0.001) return;

        let offset = startOffset;
        if (offset < safeStart || offset >= safeEnd - 0.005) {
          offset = safeStart;
        }

        const source = ctx.createBufferSource();
        source.buffer = activeBuffer;
        source.connect(ctx.destination);

        if (loopEnabled) {
          source.loop = true;
          source.loopStart = safeStart;
          source.loopEnd = safeEnd;
          source.start(0, offset);
        } else {
          source.loop = false;
          source.start(0, offset, safeEnd - offset);
        }

        sourceNodeRef.current = source;
        playbackRef.current = {
          ctxStartTime: ctx.currentTime,
          offsetSec: offset,
          rangeStart: safeStart,
          rangeEnd: safeEnd,
          loop: loopEnabled,
        };
        setIsPlaying(true);

        source.onended = () => {
          if (sourceNodeRef.current === source) {
            sourceNodeRef.current = null;
            if (rafRef.current !== null) {
              cancelAnimationFrame(rafRef.current);
              rafRef.current = null;
            }
            setIsPlaying(false);
            setPlayheadSec(safeStart);
          }
        };

        const tick = () => {
          const currentCtx = audioCtxRef.current;
          if (!currentCtx || sourceNodeRef.current !== source) return;
          const p = playbackRef.current;
          const elapsed = currentCtx.currentTime - p.ctxStartTime;
          const segLen = p.rangeEnd - p.rangeStart;

          if (p.loop && segLen > 0) {
            const rel = ((p.offsetSec - p.rangeStart) + elapsed) % segLen;
            setPlayheadSec(p.rangeStart + rel);
          } else {
            const cur = Math.min(p.rangeEnd, p.offsetSec + elapsed);
            setPlayheadSec(cur);
          }

          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        setNotice({
          type: "error",
          message: err instanceof Error ? err.message : "無法啟動音訊播放。",
        });
      }
    },
    [activeBuffer, ensureAudioContext, loopEnabled, stopPlaybackInternal]
  );

  const handlePlayToggle = useCallback(() => {
    if (!activeBuffer) return;
    if (isPlaying) {
      stopPlaybackInternal(false);
      return;
    }
    void startPlayback(0, activeBuffer.duration, playheadSec);
  }, [activeBuffer, isPlaying, playheadSec, startPlayback, stopPlaybackInternal]);

  const handlePlaySelection = useCallback(() => {
    if (!activeBuffer) return;
    const hasSelection = selectionEnd > selectionStart + 0.005;
    const start = hasSelection ? selectionStart : 0;
    const end = hasSelection ? selectionEnd : activeBuffer.duration;
    void startPlayback(start, end, start);
  }, [activeBuffer, selectionEnd, selectionStart, startPlayback]);

  const handleStop = useCallback(() => {
    stopPlaybackInternal(true);
  }, [stopPlaybackInternal]);

  const handleFilesAdded = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsDecoding(true);
      setNotice(null);

      try {
        const ctx = await ensureAudioContext();
        const decoded: AudioClip[] = [];
        const failed: string[] = [];

        for (const file of files) {
          try {
            const arrayBuf = await file.arrayBuffer();
            const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
            decoded.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: file.name,
              buffer: audioBuf,
              history: [],
            });
          } catch {
            failed.push(file.name);
          }
        }

        if (decoded.length > 0) {
          setClips((prev) => [...prev, ...decoded]);
          if (!activeClipId) {
            setActiveClipId(decoded[0].id);
            setSelectionStart(0);
            setSelectionEnd(decoded[0].buffer.duration);
            setPlayheadSec(0);
          }
          setNotice({
            type: failed.length > 0 ? "info" : "success",
            message:
              failed.length > 0
                ? `已載入 ${decoded.length} 個音檔，${failed.length} 個檔案無法解碼 (${failed.join(", ")})。`
                : `已載入 ${decoded.length} 個音檔至佇列。`,
          });
        } else if (failed.length > 0) {
          setNotice({
            type: "error",
            message: `無法解碼選取的音訊檔案：${failed.join(", ")}`,
          });
        }
      } catch (err) {
        setNotice({
          type: "error",
          message: err instanceof Error ? err.message : "音檔解碼失敗。",
        });
      } finally {
        setIsDecoding(false);
      }
    },
    [activeClipId, ensureAudioContext]
  );

  const handleGenerateTestAudio = useCallback(async () => {
    try {
      const ctx = await ensureAudioContext();
      const buffer = synthesizeTestBuffer(ctx);
      const id = `synth-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newClip: AudioClip = {
        id,
        name: `test_tone_440hz_${clips.length + 1}.wav`,
        buffer,
        history: [],
      };
      stopPlaybackInternal(true);
      setClips((prev) => [...prev, newClip]);
      setActiveClipId(id);
      setSelectionStart(0);
      setSelectionEnd(buffer.duration);
      setNotice({
        type: "success",
        message: "已合成 4.0 秒 440Hz 立體聲測試音訊，可直接進行選區剪切、淡入淡出或頭尾銜接測試。",
      });
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "無法產生測試音訊。",
      });
    }
  }, [clips.length, ensureAudioContext, stopPlaybackInternal]);

  const handleSelectClip = useCallback(
    (clip: AudioClip) => {
      if (clip.id === activeClipId) return;
      stopPlaybackInternal(true);
      setActiveClipId(clip.id);
      setSelectionStart(0);
      setSelectionEnd(clip.buffer.duration);
    },
    [activeClipId, stopPlaybackInternal]
  );

  const handleMoveClip = useCallback((index: number, direction: -1 | 1) => {
    setClips((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  }, []);

  const handleRemoveClip = useCallback(
    (id: string) => {
      if (id === activeClipId) {
        stopPlaybackInternal(true);
      }
      setClips((prev) => {
        const next = prev.filter((c) => c.id !== id);
        if (id === activeClipId) {
          const fallback = next[0] ?? null;
          setActiveClipId(fallback ? fallback.id : null);
          setSelectionStart(0);
          setSelectionEnd(fallback ? fallback.buffer.duration : 0);
        }
        return next;
      });
    },
    [activeClipId, stopPlaybackInternal]
  );

  const commitActiveBufferEdit = useCallback(
    (newBuffer: AudioBuffer, successMessage: string) => {
      if (!activeClipId) return;
      stopPlaybackInternal(true);
      setClips((prev) =>
        prev.map((clip) => {
          if (clip.id !== activeClipId) return clip;
          const nextHistory = [...clip.history, clip.buffer].slice(-MAX_UNDO_STEPS);
          return {
            ...clip,
            buffer: newBuffer,
            history: nextHistory,
          };
        })
      );
      setSelectionStart(0);
      setSelectionEnd(newBuffer.duration);
      setNotice({ type: "success", message: successMessage });
    },
    [activeClipId, stopPlaybackInternal]
  );

  const handleUndo = useCallback(() => {
    if (!activeClip || activeClip.history.length === 0) return;
    stopPlaybackInternal(true);
    const previousBuffer = activeClip.history[activeClip.history.length - 1];
    setClips((prev) =>
      prev.map((clip) => {
        if (clip.id !== activeClip.id) return clip;
        return {
          ...clip,
          buffer: previousBuffer,
          history: clip.history.slice(0, -1),
        };
      })
    );
    setSelectionStart(0);
    setSelectionEnd(previousBuffer.duration);
    setNotice({ type: "info", message: "已還原上一步音訊編輯。" });
  }, [activeClip, stopPlaybackInternal]);

  const handleTrim = useCallback(async () => {
    if (!activeBuffer) return;
    try {
      const ctx = await ensureAudioContext();
      const trimmed = trimAudioBuffer(ctx, activeBuffer, selectionStart, selectionEnd);
      commitActiveBufferEdit(
        trimmed,
        `已保留選區 ${formatTime(selectionStart)} - ${formatTime(selectionEnd)} (新長度 ${formatTime(trimmed.duration)})。`
      );
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "保留選區失敗。",
      });
    }
  }, [activeBuffer, commitActiveBufferEdit, ensureAudioContext, selectionEnd, selectionStart]);

  const handleCut = useCallback(async () => {
    if (!activeBuffer) return;
    try {
      const ctx = await ensureAudioContext();
      const cut = cutAudioBuffer(ctx, activeBuffer, selectionStart, selectionEnd);
      commitActiveBufferEdit(
        cut,
        `已剪除選區 ${formatTime(selectionStart)} - ${formatTime(selectionEnd)} (新長度 ${formatTime(cut.duration)})。`
      );
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "剪除選區失敗。",
      });
    }
  }, [activeBuffer, commitActiveBufferEdit, ensureAudioContext, selectionEnd, selectionStart]);

  const handleApplyFades = useCallback(async () => {
    if (!activeBuffer) return;
    if (fadeInSec <= 0 && fadeOutSec <= 0) {
      setNotice({
        type: "info",
        message: "請設定大於 0 秒的淡入或淡出時間。",
      });
      return;
    }
    try {
      const ctx = await ensureAudioContext();
      const processed = applyFadesToBuffer(
        ctx,
        activeBuffer,
        fadeInSec,
        fadeOutSec,
        fadeCurve
      );
      commitActiveBufferEdit(
        processed,
        `已套用 ${fadeCurve === "equal-power" ? "Sin/Cos 等功率" : "線性"} 淡入 (${fadeInSec.toFixed(2)}s) / 淡出 (${fadeOutSec.toFixed(2)}s)。`
      );
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "套用淡入淡出失敗。",
      });
    }
  }, [activeBuffer, commitActiveBufferEdit, ensureAudioContext, fadeCurve, fadeInSec, fadeOutSec]);

  const handleMergeAll = useCallback(async () => {
    if (clips.length < 2) {
      setNotice({
        type: "info",
        message: "至少需要 2 個音軌才能進行多檔合併。",
      });
      return;
    }
    setIsMerging(true);
    try {
      const ctx = await ensureAudioContext();
      const merged = await mergeAudioBuffers(
        ctx,
        clips.map((c) => c.buffer),
        overlapSec,
        crossfadeCurve
      );
      const id = `merged-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const mergedClip: AudioClip = {
        id,
        name: `merged_${clips.length}tracks.wav`,
        buffer: merged,
        history: [],
      };
      stopPlaybackInternal(true);
      setClips((prev) => [...prev, mergedClip]);
      setActiveClipId(id);
      setSelectionStart(0);
      setSelectionEnd(merged.duration);
      setNotice({
        type: "success",
        message: `已使用 ${crossfadeCurve === "equal-power" ? "Sin/Cos 等功率" : "線性"} 曲線合併 ${clips.length} 個音軌 (重疊 ${overlapSec.toFixed(2)}s，總長 ${formatTime(merged.duration)})。`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "多檔合併失敗。",
      });
    } finally {
      setIsMerging(false);
    }
  }, [clips, crossfadeCurve, ensureAudioContext, overlapSec, stopPlaybackInternal]);

  const handleHeadToTailSeam = useCallback(async () => {
    if (!activeBuffer) return;
    try {
      const ctx = await ensureAudioContext();
      const seamed = applyHeadToTailSeam(ctx, activeBuffer, overlapSec, crossfadeCurve);
      commitActiveBufferEdit(
        seamed,
        `已完成單軌頭尾銜接 (${crossfadeCurve === "equal-power" ? "Sin/Cos 等功率" : "線性"}，重疊 ${overlapSec.toFixed(2)}s)，開啟循環播放即可聆聽無縫接點。`
      );
      setLoopEnabled(true);
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "頭尾銜接處理失敗。",
      });
    }
  }, [activeBuffer, commitActiveBufferEdit, crossfadeCurve, ensureAudioContext, overlapSec]);

  const handleExportWav = useCallback(() => {
    if (!activeBuffer) return;
    try {
      const blob = encodeWav(activeBuffer);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const safeName = (exportFilename.trim() || "edited_audio").replace(/\.wav$/i, "");
      anchor.href = url;
      anchor.download = `${safeName}.wav`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setNotice({
        type: "success",
        message: `已匯出 16-bit PCM WAV：${safeName}.wav (${formatBytes(blob.size)})`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "WAV 匯出失敗。",
      });
    }
  }, [activeBuffer, exportFilename]);

  // Canvas pointer events for range selection & click-to-seek
  const clientXToTime = useCallback(
    (clientX: number): number => {
      const canvas = canvasRef.current;
      if (!canvas || duration <= 0) return 0;
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * duration;
    },
    [duration]
  );

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!activeBuffer || duration <= 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const t = clientXToTime(e.clientX);
      dragRef.current = {
        active: true,
        anchorSec: t,
        startClientX: e.clientX,
        moved: false,
      };
    },
    [activeBuffer, clientXToTime, duration]
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!dragRef.current.active || duration <= 0) return;
      if (Math.abs(e.clientX - dragRef.current.startClientX) >= 3) {
        dragRef.current.moved = true;
      }
      if (!dragRef.current.moved) return;
      const cur = clientXToTime(e.clientX);
      const a = Math.min(dragRef.current.anchorSec, cur);
      const b = Math.max(dragRef.current.anchorSec, cur);
      setSelectionStart(Number(a.toFixed(3)));
      setSelectionEnd(Number(b.toFixed(3)));
    },
    [clientXToTime, duration]
  );

  const handleCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
      if (!dragRef.current.moved && duration > 0) {
        const t = clientXToTime(e.clientX);
        setPlayheadSec(t);
        if (isPlaying && activeBuffer) {
          void startPlayback(0, activeBuffer.duration, t);
        }
      }
    },
    [activeBuffer, clientXToTime, duration, isPlaying, startPlayback]
  );

  const selectionDuration = Math.max(0, selectionEnd - selectionStart);
  const canUndo = Boolean(activeClip && activeClip.history.length > 0);

  return (
    <ToolShell
      code="MOD_07"
      category="AUDIO_TOOLS"
      title="音頻剪輯台"
      description="純前端 Web Audio API 波形繪製、區間剪切、多檔合併、淡入淡出與頭尾等功率銜接，並支援 WAV 匯出。"
      status="READY"
      headerRight={
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
            {activeBuffer
              ? `${(activeBuffer.sampleRate / 1000).toFixed(1)}kHz // ${activeBuffer.numberOfChannels}CH // ${formatTime(activeBuffer.duration)}`
              : "NO_ACTIVE_TRACK"}
          </div>
          <button
            type="button"
            onClick={() => void handleGenerateTestAudio()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[#22C55E] hover:text-[#22C55E]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#22C55E]" />
            <span>產生測試音訊 (440Hz)</span>
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {/* Status Notice */}
        {notice && (
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
              notice.type === "error"
                ? "border-red-500/40 bg-red-500/10 text-red-300"
                : notice.type === "success"
                  ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[var(--text-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)]"
            }`}
          >
            <div className="flex items-center gap-2 font-mono">
              {notice.type === "error" ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
              )}
              <span>{notice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label="關閉訊息"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Primary Waveform & Transport Deck */}
        <section className="wb-card rounded-lg p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <AudioWaveform className="h-4 w-4 shrink-0 text-[#22C55E]" />
              <span className="font-mono text-xs font-medium tracking-wider text-[var(--text-muted)]">
                WAVEFORM_VIEWPORT
              </span>
              {activeClip && (
                <span className="truncate rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)]">
                  {activeClip.name}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>復原 ({activeClip?.history.length ?? 0})</span>
              </button>
              <button
                type="button"
                disabled={!activeBuffer}
                onClick={() => {
                  setSelectionStart(0);
                  setSelectionEnd(duration);
                }}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>全選區間</span>
              </button>
            </div>
          </div>

          {/* Interactive HiDPI Canvas */}
          <div
            ref={canvasContainerRef}
            className="relative overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)]"
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              className="block h-[208px] w-full cursor-crosshair touch-none select-none"
            />
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[var(--text-muted)]">
            <span>拖曳波形以選取區間，單擊可定位播放頭；琥珀色虛線為淡入/淡出預覽範圍</span>
            <span>
              PLAYHEAD:{" "}
              <span className="text-[var(--text-primary)]">
                {formatTime(playheadSec)}
              </span>{" "}
              / {formatTime(duration)}
            </span>
          </div>

          {/* Transport + Selection Range Controls */}
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 lg:grid-cols-12 lg:items-center">
            {/* Playback Transport */}
            <div className="flex flex-wrap items-center gap-2 lg:col-span-5">
              <button
                type="button"
                disabled={!activeBuffer}
                onClick={handlePlayToggle}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#22C55E] px-3.5 py-1.5 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>暫停</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>播放</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!activeBuffer}
                onClick={handlePlaySelection}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 text-[#22C55E]" />
                <span>播放選區</span>
              </button>

              <button
                type="button"
                disabled={!activeBuffer}
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5" />
                <span>停止</span>
              </button>

              <button
                type="button"
                disabled={!activeBuffer}
                onClick={() => setLoopEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  loopEnabled
                    ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
                <span>循環</span>
              </button>
            </div>

            {/* Selection Inputs & Trim/Cut */}
            <div className="flex flex-wrap items-center gap-2 lg:col-span-7 lg:justify-end">
              <label className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs">
                <span className="text-[var(--text-muted)]">START(s)</span>
                <input
                  type="number"
                  min={0}
                  max={duration}
                  step={0.01}
                  disabled={!activeBuffer}
                  value={Number(selectionStart.toFixed(3))}
                  onChange={(e) => {
                    const val = Math.max(0, Math.min(duration, Number(e.target.value) || 0));
                    setSelectionStart(val);
                    if (val > selectionEnd) setSelectionEnd(val);
                  }}
                  className="w-16 bg-transparent text-right text-[var(--text-primary)] focus:outline-none disabled:opacity-40"
                />
              </label>

              <label className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs">
                <span className="text-[var(--text-muted)]">END(s)</span>
                <input
                  type="number"
                  min={0}
                  max={duration}
                  step={0.01}
                  disabled={!activeBuffer}
                  value={Number(selectionEnd.toFixed(3))}
                  onChange={(e) => {
                    const val = Math.max(0, Math.min(duration, Number(e.target.value) || 0));
                    setSelectionEnd(val);
                    if (val < selectionStart) setSelectionStart(val);
                  }}
                  className="w-16 bg-transparent text-right text-[var(--text-primary)] focus:outline-none disabled:opacity-40"
                />
              </label>

              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                LEN {formatTime(selectionDuration)}
              </span>

              <button
                type="button"
                disabled={!activeBuffer || selectionDuration <= 0.001}
                onClick={() => void handleTrim()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[#22C55E] hover:text-[#22C55E] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>保留選區 (Trim)</span>
              </button>

              <button
                type="button"
                disabled={!activeBuffer || selectionDuration <= 0.001}
                onClick={() => void handleCut()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-red-400 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>剪除選區 (Cut)</span>
              </button>
            </div>
          </div>
        </section>

        {/* Bento Workspace Grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Column: Upload & Clip Queue */}
          <section className="wb-card flex flex-col gap-4 rounded-lg p-4 sm:p-5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileAudio className="h-4 w-4 text-[#22C55E]" />
                <h2 className="font-mono text-xs font-medium tracking-wider text-[var(--text-primary)]">
                  CLIP_QUEUE // 音軌佇列
                </h2>
              </div>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {clips.length} TRACKS
              </span>
            </div>

            {/* Drag-and-drop Upload Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFiles(false);
                if (e.dataTransfer.files.length > 0) {
                  void handleFilesAdded(e.dataTransfer.files);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-5 text-center transition-colors ${
                isDraggingFiles
                  ? "border-[#22C55E] bg-[#22C55E]/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
              }`}
            >
              <Upload className="h-5 w-5 text-[#22C55E]" />
              <div className="text-xs font-medium text-[var(--text-primary)]">
                {isDecoding ? "正在解碼音訊檔案..." : "拖曳音檔至此，或點擊選擇檔案"}
              </div>
              <div className="font-mono text-[10px] text-[var(--text-muted)]">
                WAV / MP3 / OGG / M4A / FLAC (支援多檔載入)
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void handleFilesAdded(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
            </div>

            {/* Clip List */}
            <div className="flex max-h-[340px] flex-col gap-2 overflow-y-auto pr-0.5">
              {clips.length === 0 ? (
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-6 text-center font-mono text-xs text-[var(--text-muted)]">
                  佇列為空，請上傳音檔或產生 440Hz 測試音訊
                </div>
              ) : (
                clips.map((clip, idx) => {
                  const isActive = clip.id === activeClipId;
                  return (
                    <div
                      key={clip.id}
                      onClick={() => handleSelectClip(clip)}
                      className={`group flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2.5 transition-colors ${
                        isActive
                          ? "border-[#22C55E] bg-[#22C55E]/10"
                          : "border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {clip.name}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                          <span className="text-[var(--text-secondary)]">
                            {formatTime(clip.buffer.duration)}
                          </span>
                          <span>{(clip.buffer.sampleRate / 1000).toFixed(1)}kHz</span>
                          <span>{clip.buffer.numberOfChannels}CH</span>
                        </div>
                      </div>

                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveClip(idx, -1)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-30"
                          title="上移"
                          aria-label="上移音軌"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === clips.length - 1}
                          onClick={() => handleMoveClip(idx, 1)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-30"
                          title="下移"
                          aria-label="下移音軌"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveClip(clip.id)}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 text-[var(--text-secondary)] hover:border-red-400 hover:text-red-300"
                          title="移除"
                          aria-label="移除音軌"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Right Column: Fade, Crossfade Merge / Seam, WAV Export */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            {/* Fade In / Fade Out Card */}
            <section className="wb-card rounded-lg p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Volume2 className="h-4 w-4 text-[#22C55E]" />
                  <h2 className="font-mono text-xs font-medium tracking-wider text-[var(--text-primary)]">
                    ENVELOPE // 淡入淡出
                  </h2>
                </div>

                <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFadeCurve("linear")}
                    className={`rounded px-2.5 py-1 transition-colors ${
                      fadeCurve === "linear"
                        ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    線性 Linear
                  </button>
                  <button
                    type="button"
                    onClick={() => setFadeCurve("equal-power")}
                    className={`rounded px-2.5 py-1 transition-colors ${
                      fadeCurve === "equal-power"
                        ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Sin/Cos 等功率
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                  <div className="mb-2 flex items-center justify-between font-mono text-xs">
                    <span className="text-[var(--text-secondary)]">淡入時間 (Fade In)</span>
                    <span className="text-[var(--text-primary)]">{fadeInSec.toFixed(2)}s</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(5, Math.floor(duration))}
                      step={0.05}
                      value={fadeInSec}
                      onChange={(e) => setFadeInSec(Number(e.target.value))}
                      className="h-1.5 flex-1 cursor-pointer accent-[#22C55E]"
                    />
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={0.05}
                      value={fadeInSec}
                      onChange={(e) => setFadeInSec(Math.max(0, Number(e.target.value) || 0))}
                      className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-1 text-right font-mono text-xs text-[var(--text-primary)] focus:border-[#22C55E] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                  <div className="mb-2 flex items-center justify-between font-mono text-xs">
                    <span className="text-[var(--text-secondary)]">淡出時間 (Fade Out)</span>
                    <span className="text-[var(--text-primary)]">{fadeOutSec.toFixed(2)}s</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(5, Math.floor(duration))}
                      step={0.05}
                      value={fadeOutSec}
                      onChange={(e) => setFadeOutSec(Number(e.target.value))}
                      className="h-1.5 flex-1 cursor-pointer accent-[#22C55E]"
                    />
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={0.05}
                      value={fadeOutSec}
                      onChange={(e) => setFadeOutSec(Math.max(0, Number(e.target.value) || 0))}
                      className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-1 text-right font-mono text-xs text-[var(--text-primary)] focus:border-[#22C55E] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  disabled={!activeBuffer}
                  onClick={() => void handleApplyFades()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[#22C55E] hover:text-[#22C55E] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>套用淡入淡出</span>
                </button>
              </div>
            </section>

            {/* Crossfade Merge & Head-to-Tail Seam Card */}
            <section className="wb-card rounded-lg p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Combine className="h-4 w-4 text-[#22C55E]" />
                  <h2 className="font-mono text-xs font-medium tracking-wider text-[var(--text-primary)]">
                    CROSSFADE_JOIN // 多檔合併與頭尾銜接
                  </h2>
                </div>

                <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCrossfadeCurve("linear")}
                    className={`rounded px-2.5 py-1 transition-colors ${
                      crossfadeCurve === "linear"
                        ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    線性 Linear
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrossfadeCurve("equal-power")}
                    className={`rounded px-2.5 py-1 transition-colors ${
                      crossfadeCurve === "equal-power"
                        ? "bg-[var(--bg-elevated)] text-[#22C55E]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Sin/Cos 等功率
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <CrossfadeCurveDiagram mode={crossfadeCurve} />

                <div className="flex flex-col justify-between gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                  <div>
                    <div className="mb-2 flex items-center justify-between font-mono text-xs">
                      <span className="text-[var(--text-secondary)]">交叉重疊時間 (Overlap)</span>
                      <span className="text-[#22C55E]">{overlapSec.toFixed(2)}s</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0}
                        max={5}
                        step={0.05}
                        value={overlapSec}
                        onChange={(e) => setOverlapSec(Number(e.target.value))}
                        className="h-1.5 flex-1 cursor-pointer accent-[#22C55E]"
                      />
                      <input
                        type="number"
                        min={0}
                        max={5}
                        step={0.05}
                        value={overlapSec}
                        onChange={(e) =>
                          setOverlapSec(Math.max(0, Math.min(5, Number(e.target.value) || 0)))
                        }
                        className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-1 text-right font-mono text-xs text-[var(--text-primary)] focus:border-[#22C55E] focus:outline-none"
                      />
                    </div>
                  </div>
                  <p className="font-mono text-[10px] leading-relaxed text-[var(--text-muted)]">
                    {crossfadeCurve === "equal-power"
                      ? "等功率曲線以 cos/sin 交疊，總能量恆定 (cos^2 + sin^2 = 1)，避免接點音量凹陷。"
                      : "線性曲線以 1-t 與 t 交疊，適合高度相關或同相位的音訊銜接。"}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={clips.length < 2 || isMerging}
                  onClick={() => void handleMergeAll()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[#22C55E] hover:text-[#22C55E] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Combine className="h-3.5 w-3.5" />
                  <span>
                    {isMerging
                      ? "合併處理中..."
                      : `合併所有音軌 (${clips.length})`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!activeBuffer || overlapSec <= 0}
                  onClick={() => void handleHeadToTailSeam()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[#22C55E] hover:text-[#22C55E] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Repeat className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span>單軌頭尾銜接 (Loop Seam)</span>
                </button>
              </div>
            </section>

            {/* WAV Export Card */}
            <section className="wb-card rounded-lg p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Download className="h-4 w-4 text-[#22C55E]" />
                  <h2 className="font-mono text-xs font-medium tracking-wider text-[var(--text-primary)]">
                    EXPORT_WAV // 16-BIT PCM RIFF 匯出
                  </h2>
                </div>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  PCM_S16LE
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">SAMPLE_RATE</div>
                  <div className="mt-0.5 font-mono text-xs text-[var(--text-primary)]">
                    {activeBuffer ? `${activeBuffer.sampleRate} Hz` : "--"}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">CHANNELS</div>
                  <div className="mt-0.5 font-mono text-xs text-[var(--text-primary)]">
                    {activeBuffer
                      ? activeBuffer.numberOfChannels === 1
                        ? "1 (Mono)"
                        : `${activeBuffer.numberOfChannels} (Stereo)`
                      : "--"}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">DURATION</div>
                  <div className="mt-0.5 font-mono text-xs text-[var(--text-primary)]">
                    {activeBuffer ? formatTime(activeBuffer.duration) : "--"}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">EST_SIZE</div>
                  <div className="mt-0.5 font-mono text-xs text-[#22C55E]">
                    {activeBuffer ? formatBytes(estimateWavSize(activeBuffer)) : "--"}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-1.5 font-mono text-xs focus-within:border-[#22C55E]">
                  <input
                    type="text"
                    value={exportFilename}
                    onChange={(e) => setExportFilename(e.target.value)}
                    disabled={!activeBuffer}
                    placeholder="output_filename"
                    className="w-full bg-transparent text-[var(--text-primary)] focus:outline-none disabled:opacity-40"
                  />
                  <span className="ml-1 shrink-0 text-[var(--text-muted)]">.wav</span>
                </div>

                <button
                  type="button"
                  disabled={!activeBuffer}
                  onClick={handleExportWav}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#22C55E] px-4 py-2 font-mono text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>匯出 WAV</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}

export default AudioEditor;
