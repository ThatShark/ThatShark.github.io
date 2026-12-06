"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BellOff,
  BellRing,
  Check,
  Clock,
  Copy,
  Dices,
  Flag,
  Globe,
  Hourglass,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

type UtilityTab = "stopwatch" | "countdown" | "clock" | "random";

interface LapRecord {
  id: number;
  splitMs: number;
  totalMs: number;
}

interface RandomHistoryEntry {
  id: string;
  timestamp: string;
  min: number;
  max: number;
  count: number;
  allowDuplicates: boolean;
  values: number[];
}

interface WorldClockZone {
  zone: string;
  code: string;
  label: string;
}

interface WebkitAudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

const COUNTDOWN_PRESETS: ReadonlyArray<{ label: string; seconds: number }> = [
  { label: "30s", seconds: 30 },
  { label: "1m", seconds: 60 },
  { label: "3m", seconds: 180 },
  { label: "5m", seconds: 300 },
  { label: "10m", seconds: 600 },
  { label: "25m", seconds: 1500 },
];

const WORLD_CLOCK_ZONES: ReadonlyArray<WorldClockZone> = [
  { zone: "UTC", code: "UTC", label: "協調世界時" },
  { zone: "Asia/Taipei", code: "TPE", label: "台北" },
  { zone: "Asia/Tokyo", code: "TYO", label: "東京" },
  { zone: "America/New_York", code: "NYC", label: "紐約" },
  { zone: "Europe/London", code: "LON", label: "倫敦" },
];

function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, "0");
}

function pad3(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(3, "0");
}

function formatStopwatchParts(ms: number): { main: string; millis: string } {
  const safe = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  const millis = safe % 1_000;
  return {
    main: `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`,
    millis: `.${pad3(millis)}`,
  };
}

function formatStopwatchFull(ms: number): string {
  const { main, millis } = formatStopwatchParts(ms);
  return `${main}${millis}`;
}

function formatCountdownDisplay(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

function formatUtcOffset(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const h = Math.floor(absMin / 60);
  const m = absMin % 60;
  return `UTC${sign}${pad2(h)}:${pad2(m)}`;
}

function formatLocalClockParts(
  date: Date,
  use12Hour: boolean
): { time: string; millis: string; period: string | null } {
  const hours24 = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();
  const millis = date.getMilliseconds();

  if (use12Hour) {
    const period = hours24 >= 12 ? "PM" : "AM";
    const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
    return {
      time: `${pad2(hours12)}:${pad2(minutes)}:${pad2(seconds)}`,
      millis: `.${pad3(millis)}`,
      period,
    };
  }

  return {
    time: `${pad2(hours24)}:${pad2(minutes)}:${pad2(seconds)}`,
    millis: `.${pad3(millis)}`,
    period: null,
  };
}

function formatWorldZone(
  date: Date,
  timeZone: string,
  use12Hour: boolean
): { time: string; dateStr: string; tzName: string } {
  const timeFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: use12Hour,
  });

  const dateFormatter = new Intl.DateTimeFormat("zh-TW", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });

  const tzFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
  });
  const tzPart =
    tzFormatter.formatToParts(date).find((p) => p.type === "timeZoneName")
      ?.value ?? timeZone;

  return {
    time: timeFormatter.format(date),
    dateStr: dateFormatter.format(date),
    tzName: tzPart,
  };
}

function secureRandomInt(min: number, max: number): number {
  const range = max - min + 1;
  if (range <= 1) return min;

  if (range <= 0x1_0000_0000) {
    const uint32Max = 0x1_0000_0000;
    const limit = uint32Max - (uint32Max % range);
    const buf = new Uint32Array(1);
    let val = 0;
    do {
      window.crypto.getRandomValues(buf);
      val = buf[0];
    } while (val >= limit);
    return min + (val % range);
  }

  // 53-bit safe integer rejection sampling (ES2017-compatible)
  const max53 = 0x20_0000_0000_0000; // 2^53
  const limit = max53 - (max53 % range);
  const buf = new Uint32Array(2);
  let val = 0;
  do {
    window.crypto.getRandomValues(buf);
    val = (buf[0] >>> 11) * 0x1_0000_0000 + buf[1];
  } while (val >= limit);
  return min + (val % range);
}

function generateSecureNumbers(
  min: number,
  max: number,
  count: number,
  allowDuplicates: boolean,
  sortAsc: boolean
): number[] {
  const results: number[] = [];

  if (allowDuplicates) {
    for (let i = 0; i < count; i++) {
      results.push(secureRandomInt(min, max));
    }
  } else {
    // Sparse Fisher-Yates: O(count) time and space, uniform without replacement
    const range = max - min + 1;
    const swapped = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const j = secureRandomInt(i, range - 1);
      const valI = swapped.get(i) ?? i;
      const valJ = swapped.get(j) ?? j;
      swapped.set(j, valI);
      results.push(min + valJ);
    }
  }

  if (sortAsc) {
    results.sort((a, b) => a - b);
  }

  return results;
}

export function TimerUtils() {
  const [activeTab, setActiveTab] = useState<UtilityTab>("stopwatch");

  // Shared clipboard feedback key
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const copyToClipboard = useCallback(async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1600);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }, []);

  // =========================================================================
  // 1. STOPWATCH STATE
  // =========================================================================
  const [swRunning, setSwRunning] = useState(false);
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const [swLaps, setSwLaps] = useState<LapRecord[]>([]);
  const swStartRef = useRef<number>(0);
  const swBaseElapsedRef = useRef<number>(0);
  const swRafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!swRunning) {
      if (swRafRef.current !== null) {
        window.cancelAnimationFrame(swRafRef.current);
        swRafRef.current = null;
      }
      return;
    }

    const tick = (now: number) => {
      setSwElapsedMs(swBaseElapsedRef.current + (now - swStartRef.current));
      swRafRef.current = window.requestAnimationFrame(tick);
    };
    swRafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (swRafRef.current !== null) {
        window.cancelAnimationFrame(swRafRef.current);
        swRafRef.current = null;
      }
    };
  }, [swRunning]);

  const handleSwToggle = useCallback(() => {
    if (swRunning) {
      const now = performance.now();
      const total = swBaseElapsedRef.current + (now - swStartRef.current);
      swBaseElapsedRef.current = total;
      setSwElapsedMs(total);
      setSwRunning(false);
    } else {
      swStartRef.current = performance.now();
      setSwRunning(true);
    }
  }, [swRunning]);

  const handleSwLap = useCallback(() => {
    const currentTotal = swRunning
      ? swBaseElapsedRef.current + (performance.now() - swStartRef.current)
      : swElapsedMs;
    if (currentTotal <= 0) return;

    setSwLaps((prev) => {
      const prevTotal = prev.length > 0 ? prev[0].totalMs : 0;
      const splitMs = Math.max(0, currentTotal - prevTotal);
      return [
        {
          id: prev.length + 1,
          splitMs,
          totalMs: currentTotal,
        },
        ...prev,
      ];
    });
  }, [swRunning, swElapsedMs]);

  const handleSwReset = useCallback(() => {
    setSwRunning(false);
    swBaseElapsedRef.current = 0;
    swStartRef.current = 0;
    setSwElapsedMs(0);
    setSwLaps([]);
  }, []);

  const handleSwClearLaps = useCallback(() => {
    setSwLaps([]);
  }, []);

  const swLapExtremes = useMemo(() => {
    if (swLaps.length < 2) {
      return { fastest: null as number | null, slowest: null as number | null };
    }
    let minSplit = Infinity;
    let maxSplit = -Infinity;
    for (const lap of swLaps) {
      if (lap.splitMs < minSplit) minSplit = lap.splitMs;
      if (lap.splitMs > maxSplit) maxSplit = lap.splitMs;
    }
    if (minSplit === maxSplit) {
      return { fastest: null as number | null, slowest: null as number | null };
    }
    return { fastest: minSplit, slowest: maxSplit };
  }, [swLaps]);

  const swAvgSplitMs = useMemo(() => {
    if (swLaps.length === 0) return 0;
    const sum = swLaps.reduce((acc, l) => acc + l.splitMs, 0);
    return sum / swLaps.length;
  }, [swLaps]);

  const handleCopyLaps = useCallback(() => {
    if (swLaps.length === 0) return;
    const ordered = [...swLaps].reverse();
    const header = "Lap,Split,Cumulative";
    const rows = ordered.map(
      (lap) =>
        `#${pad2(lap.id)},${formatStopwatchFull(lap.splitMs)},${formatStopwatchFull(lap.totalMs)}`
    );
    void copyToClipboard([header, ...rows].join("\n"), "sw-laps");
  }, [swLaps, copyToClipboard]);

  // =========================================================================
  // 2. COUNTDOWN TIMER + WEB AUDIO API STATE
  // =========================================================================
  const [cdHours, setCdHours] = useState(0);
  const [cdMinutes, setCdMinutes] = useState(5);
  const [cdSeconds, setCdSeconds] = useState(0);
  const [cdTotalMs, setCdTotalMs] = useState(5 * 60 * 1000);
  const [cdRemainingMs, setCdRemainingMs] = useState(5 * 60 * 1000);
  const [cdRunning, setCdRunning] = useState(false);
  const [cdFinished, setCdFinished] = useState(false);
  const [cdMuted, setCdMuted] = useState(false);

  const cdTargetEndRef = useRef<number>(0);
  const cdRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const alarmIntervalRef = useRef<number | null>(null);
  const alarmCountRef = useRef<number>(0);
  const cdMutedRef = useRef<boolean>(cdMuted);

  useEffect(() => {
    cdMutedRef.current = cdMuted;
  }, [cdMuted]);

  const getAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    if (!audioCtxRef.current) {
      const win = window as WebkitAudioWindow;
      const AudioCtx = window.AudioContext ?? win.webkitAudioContext;
      if (!AudioCtx) return null;
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const playTerminalChime = useCallback(() => {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes: ReadonlyArray<{ freq: number; offset: number; duration: number }> = [
      { freq: 880, offset: 0, duration: 0.11 },
      { freq: 1174.66, offset: 0.14, duration: 0.11 },
      { freq: 1760, offset: 0.28, duration: 0.24 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(note.freq, now + note.offset);

      gain.gain.setValueAtTime(0.0001, now + note.offset);
      gain.gain.exponentialRampToValueAtTime(0.22, now + note.offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + note.offset + note.duration
      );

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + note.offset);
      osc.stop(now + note.offset + note.duration + 0.02);
    }
  }, [getAudioContext]);

  const stopAlarmLoop = useCallback(() => {
    if (alarmIntervalRef.current !== null) {
      window.clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
    alarmCountRef.current = 0;
  }, []);

  const triggerAlarmSequence = useCallback(() => {
    stopAlarmLoop();
    if (!cdMutedRef.current) {
      playTerminalChime();
    }
    alarmCountRef.current = 1;
    alarmIntervalRef.current = window.setInterval(() => {
      if (alarmCountRef.current >= 8) {
        stopAlarmLoop();
        return;
      }
      if (!cdMutedRef.current) {
        playTerminalChime();
      }
      alarmCountRef.current += 1;
    }, 2200);
  }, [playTerminalChime, stopAlarmLoop]);

  useEffect(() => {
    if (!cdRunning) {
      if (cdRafRef.current !== null) {
        window.cancelAnimationFrame(cdRafRef.current);
        cdRafRef.current = null;
      }
      return;
    }

    const tick = (now: number) => {
      const left = cdTargetEndRef.current - now;
      if (left <= 0) {
        setCdRemainingMs(0);
        setCdRunning(false);
        setCdFinished(true);
        triggerAlarmSequence();
        return;
      }
      setCdRemainingMs(left);
      cdRafRef.current = window.requestAnimationFrame(tick);
    };
    cdRafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (cdRafRef.current !== null) {
        window.cancelAnimationFrame(cdRafRef.current);
        cdRafRef.current = null;
      }
    };
  }, [cdRunning, triggerAlarmSequence]);

  const applyCountdownDuration = useCallback(
    (h: number, m: number, s: number) => {
      const clampedH = Math.max(0, Math.min(99, Math.floor(h) || 0));
      const clampedM = Math.max(0, Math.min(59, Math.floor(m) || 0));
      const clampedS = Math.max(0, Math.min(59, Math.floor(s) || 0));
      const total = (clampedH * 3600 + clampedM * 60 + clampedS) * 1000;

      stopAlarmLoop();
      setCdRunning(false);
      setCdFinished(false);
      setCdHours(clampedH);
      setCdMinutes(clampedM);
      setCdSeconds(clampedS);
      setCdTotalMs(total);
      setCdRemainingMs(total);
    },
    [stopAlarmLoop]
  );

  const handleCdPreset = useCallback(
    (seconds: number) => {
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      const s = seconds % 60;
      applyCountdownDuration(h, m, s);
    },
    [applyCountdownDuration]
  );

  const handleCdStartPause = useCallback(() => {
    // Prime AudioContext on direct user gesture so end-of-timer chime is allowed
    getAudioContext();

    if (cdRunning) {
      const left = Math.max(0, cdTargetEndRef.current - performance.now());
      setCdRemainingMs(left);
      setCdRunning(false);
      return;
    }

    stopAlarmLoop();
    setCdFinished(false);

    const startFrom = cdRemainingMs > 0 ? cdRemainingMs : cdTotalMs;
    if (startFrom <= 0) return;

    if (cdRemainingMs <= 0) {
      setCdRemainingMs(cdTotalMs);
    }
    cdTargetEndRef.current = performance.now() + startFrom;
    setCdRunning(true);
  }, [cdRunning, cdRemainingMs, cdTotalMs, getAudioContext, stopAlarmLoop]);

  const handleCdReset = useCallback(() => {
    stopAlarmLoop();
    setCdRunning(false);
    setCdFinished(false);
    const total = (cdHours * 3600 + cdMinutes * 60 + cdSeconds) * 1000;
    setCdTotalMs(total);
    setCdRemainingMs(total);
  }, [cdHours, cdMinutes, cdSeconds, stopAlarmLoop]);

  const handleCdDismissAlert = useCallback(() => {
    stopAlarmLoop();
    setCdFinished(false);
  }, [stopAlarmLoop]);

  const cdProgressPct = useMemo(() => {
    if (cdTotalMs <= 0) return 0;
    return Math.max(0, Math.min(100, (cdRemainingMs / cdTotalMs) * 100));
  }, [cdRemainingMs, cdTotalMs]);

  // =========================================================================
  // 3. LIVE CLOCK STATE (SSR HYDRATION-SAFE)
  // =========================================================================
  const [clockMounted, setClockMounted] = useState(false);
  const [clockNow, setClockNow] = useState<Date | null>(null);
  const [clockUse12Hour, setClockUse12Hour] = useState(false);
  const [clockShowMs, setClockShowMs] = useState(false);
  const [localTimeZone, setLocalTimeZone] = useState<string>("--");

  useEffect(() => {
    setClockMounted(true);
    setClockNow(new Date());
    try {
      setLocalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    } catch {
      setLocalTimeZone("Local");
    }
  }, []);

  useEffect(() => {
    if (!clockMounted || activeTab !== "clock") return;
    setClockNow(new Date());
    const intervalMs = clockShowMs ? 50 : 250;
    const id = window.setInterval(() => {
      setClockNow(new Date());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [clockMounted, activeTab, clockShowMs]);

  // =========================================================================
  // 4. RANDOM NUMBER GENERATOR STATE
  // =========================================================================
  const [rngMinInput, setRngMinInput] = useState("1");
  const [rngMaxInput, setRngMaxInput] = useState("100");
  const [rngCountInput, setRngCountInput] = useState("1");
  const [rngAllowDuplicates, setRngAllowDuplicates] = useState(true);
  const [rngSortAsc, setRngSortAsc] = useState(false);
  const [rngResults, setRngResults] = useState<number[]>([]);
  const [rngHistory, setRngHistory] = useState<RandomHistoryEntry[]>([]);

  const rngValidation = useMemo(() => {
    const trimmedMin = rngMinInput.trim();
    const trimmedMax = rngMaxInput.trim();
    const trimmedCount = rngCountInput.trim();

    if (trimmedMin === "" || trimmedMax === "" || trimmedCount === "") {
      return { valid: false as const, error: "請輸入完整的最小值、最大值與產生數量。" };
    }

    const min = Number(trimmedMin);
    const max = Number(trimmedMax);
    const count = Number(trimmedCount);

    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
      return { valid: false as const, error: "最小值與最大值必須為有效整數。" };
    }
    if (!Number.isSafeInteger(count) || count < 1 || count > 100) {
      return { valid: false as const, error: "產生數量必須介於 1 至 100 之間。" };
    }
    if (min > max) {
      return { valid: false as const, error: "最小值不可大於最大值 (min <= max)。" };
    }
    const span = max - min + 1;
    if (!Number.isSafeInteger(span)) {
      return {
        valid: false as const,
        error: "數值區間過大，請縮小最小值與最大值的差距。",
      };
    }
    if (!rngAllowDuplicates && count > span) {
      return {
        valid: false as const,
        error: `不允許重複時，產生數量 (${count}) 不可大於區間總數 (${span})。`,
      };
    }

    return { valid: true as const, min, max, count, error: null };
  }, [rngMinInput, rngMaxInput, rngCountInput, rngAllowDuplicates]);

  const handleRngGenerate = useCallback(() => {
    if (!rngValidation.valid) return;
    const { min, max, count } = rngValidation;
    const values = generateSecureNumbers(
      min,
      max,
      count,
      rngAllowDuplicates,
      rngSortAsc
    );
    setRngResults(values);

    const now = new Date();
    const timestamp = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
    const entry: RandomHistoryEntry = {
      id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp,
      min,
      max,
      count,
      allowDuplicates: rngAllowDuplicates,
      values,
    };

    setRngHistory((prev) => [entry, ...prev].slice(0, 10));
  }, [rngValidation, rngAllowDuplicates, rngSortAsc]);

  const rngStats = useMemo(() => {
    if (rngResults.length === 0) return null;
    let minVal = rngResults[0];
    let maxVal = rngResults[0];
    let sum = 0;
    for (const v of rngResults) {
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
      sum += v;
    }
    return {
      minVal,
      maxVal,
      sum,
      avg: (sum / rngResults.length).toFixed(2),
    };
  }, [rngResults]);

  // =========================================================================
  // GLOBAL CLEANUP ON UNMOUNT
  // =========================================================================
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (swRafRef.current !== null) {
        window.cancelAnimationFrame(swRafRef.current);
      }
      if (cdRafRef.current !== null) {
        window.cancelAnimationFrame(cdRafRef.current);
      }
      if (alarmIntervalRef.current !== null) {
        window.clearInterval(alarmIntervalRef.current);
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  // =========================================================================
  // TAB SWITCHER
  // =========================================================================
  const tabSwitcher = (
    <div
      role="tablist"
      aria-label="計時與隨機子模組"
      className="inline-flex flex-wrap gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "stopwatch"}
        onClick={() => setActiveTab("stopwatch")}
        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "stopwatch"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Timer className="h-3.5 w-3.5" />
        <span>碼表</span>
        {swRunning && activeTab !== "stopwatch" && (
          <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
        )}
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "countdown"}
        onClick={() => setActiveTab("countdown")}
        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "countdown"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Hourglass className="h-3.5 w-3.5" />
        <span>倒數計時</span>
        {(cdRunning || cdFinished) && activeTab !== "countdown" && (
          <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
        )}
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "clock"}
        onClick={() => setActiveTab("clock")}
        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "clock"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Clock className="h-3.5 w-3.5" />
        <span>即時時鐘</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "random"}
        onClick={() => setActiveTab("random")}
        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "random"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Dices className="h-3.5 w-3.5" />
        <span>隨機數字</span>
      </button>
    </div>
  );

  // Derived display values for Stopwatch & Clock
  const swParts = formatStopwatchParts(swElapsedMs);
  const localClockParts =
    clockMounted && clockNow
      ? formatLocalClockParts(clockNow, clockUse12Hour)
      : null;

  const formattedLocalDate =
    clockMounted && clockNow
      ? new Intl.DateTimeFormat("zh-TW", {
          year: "numeric",
          month: "long",
          day: "numeric",
          weekday: "long",
        }).format(clockNow)
      : "--";

  const isoString = clockMounted && clockNow ? clockNow.toISOString() : "--";
  const unixSec =
    clockMounted && clockNow ? String(Math.floor(clockNow.getTime() / 1000)) : "--";
  const unixMs = clockMounted && clockNow ? String(clockNow.getTime()) : "--";
  const utcOffsetStr =
    clockMounted && clockNow ? formatUtcOffset(clockNow) : "UTC";

  return (
    <ToolShell
      code="MOD_09"
      category="TEXT_&_UTILS"
      title="計時與隨機"
      description="高精度碼表、可自訂提示音倒數計時器、多時區即時時鐘與加密級隨機數字產生器。"
      status="READY"
      headerRight={tabSwitcher}
    >
      {/* =================================================================== */}
      {/* TAB 1: STOPWATCH                                                    */}
      {/* =================================================================== */}
      {activeTab === "stopwatch" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Hero Stopwatch Display & Controls */}
          <div className="flex flex-col gap-4 lg:col-span-7">
            <div className="wb-card rounded-lg p-6">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <div className="flex items-center gap-2 font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  <span>// HIGH_PRECISION_STOPWATCH</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] ${
                    swRunning
                      ? "border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]"
                      : swElapsedMs > 0
                        ? "border-[var(--border-hover)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      swRunning ? "bg-[#22C55E]" : "bg-[var(--text-muted)]"
                    }`}
                  />
                  {swRunning ? "RUNNING" : swElapsedMs > 0 ? "PAUSED" : "IDLE"}
                </span>
              </div>

              {/* Big Monospace Time Readout */}
              <div className="my-8 flex items-baseline justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-8">
                <span className="font-mono text-4xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums sm:text-6xl">
                  {swParts.main}
                </span>
                <span className="font-mono text-2xl font-medium text-[#22C55E] tabular-nums sm:text-3xl">
                  {swParts.millis}
                </span>
              </div>

              {/* Controls */}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSwToggle}
                  className={`inline-flex min-w-[116px] items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    swRunning
                      ? "border border-[var(--border-hover)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--text-primary)]"
                      : "bg-[#22C55E] text-[#052E16] hover:bg-[#16A34A]"
                  }`}
                >
                  {swRunning ? (
                    <>
                      <Pause className="h-4 w-4" />
                      <span>暫停</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      <span>{swElapsedMs > 0 ? "繼續" : "開始"}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSwLap}
                  disabled={!swRunning && swElapsedMs === 0}
                  className="inline-flex min-w-[100px] items-center justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  <Flag className="h-3.5 w-3.5 text-[#22C55E]" />
                  <span>分圈 (Lap)</span>
                </button>

                <button
                  type="button"
                  onClick={handleSwReset}
                  disabled={!swRunning && swElapsedMs === 0 && swLaps.length === 0}
                  className="inline-flex min-w-[92px] items-center justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>重設</span>
                </button>
              </div>
            </div>

            {/* Stopwatch Telemetry Bento Cards */}
            <div className="grid grid-cols-3 gap-3">
              <div className="wb-card rounded-lg p-4">
                <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                  LAP_COUNT
                </div>
                <div className="mt-1.5 font-mono text-xl font-semibold text-[var(--text-primary)] tabular-nums">
                  {pad2(swLaps.length)}
                </div>
              </div>
              <div className="wb-card rounded-lg p-4">
                <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                  AVG_SPLIT
                </div>
                <div className="mt-1.5 truncate font-mono text-sm font-medium text-[var(--text-primary)] tabular-nums sm:text-base">
                  {swLaps.length > 0 ? formatStopwatchFull(swAvgSplitMs) : "--:--:--.---"}
                </div>
              </div>
              <div className="wb-card rounded-lg p-4">
                <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                  BEST_SPLIT
                </div>
                <div className="mt-1.5 truncate font-mono text-sm font-medium text-[#22C55E] tabular-nums sm:text-base">
                  {swLaps.length > 0
                    ? formatStopwatchFull(
                        Math.min(...swLaps.map((l) => l.splitMs))
                      )
                    : "--:--:--.---"}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Lap Records Panel */}
          <div className="wb-card flex flex-col rounded-lg p-5 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <div className="font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  // LAP_RECORDS
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  共 {swLaps.length} 筆分圈紀錄
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyLaps}
                  disabled={swLaps.length === 0}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  {copiedKey === "sw-laps" ? (
                    <>
                      <Check className="h-3 w-3 text-[#22C55E]" />
                      <span className="text-[#22C55E]">已複製 CSV</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>複製全部</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleSwClearLaps}
                  disabled={swLaps.length === 0}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>清除</span>
                </button>
              </div>
            </div>

            {swLaps.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-12 mt-4 text-center">
                <Flag className="h-5 w-5 text-[var(--text-muted)]" />
                <p className="mt-2 font-mono text-xs text-[var(--text-muted)]">
                  NO_LAPS_RECORDED
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  啟動碼表後點擊「分圈 (Lap)」即可記錄單圈與累計耗時。
                </p>
              </div>
            ) : (
              <div className="mt-3 max-h-[360px] overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)]">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead className="sticky top-0 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[10px] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">LAP</th>
                      <th className="px-3 py-2 font-medium">單圈耗時</th>
                      <th className="px-3 py-2 font-medium text-right">累計時間</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {swLaps.map((lap) => {
                      const isFastest =
                        swLapExtremes.fastest !== null &&
                        lap.splitMs === swLapExtremes.fastest;
                      const isSlowest =
                        swLapExtremes.slowest !== null &&
                        lap.splitMs === swLapExtremes.slowest;

                      return (
                        <tr
                          key={lap.id}
                          className="transition-colors hover:bg-[var(--bg-elevated)]/60"
                        >
                          <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                            <div className="flex items-center gap-1.5">
                              <span>#{pad2(lap.id)}</span>
                              {isFastest && (
                                <span className="rounded border border-[#22C55E]/40 bg-[#22C55E]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#22C55E]">
                                  FASTEST
                                </span>
                              )}
                              {isSlowest && (
                                <span className="rounded border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-red-400">
                                  SLOWEST
                                </span>
                              )}
                            </div>
                          </td>
                          <td
                            className={`px-3 py-2.5 font-medium ${
                              isFastest
                                ? "text-[#22C55E]"
                                : isSlowest
                                  ? "text-red-400"
                                  : "text-[var(--text-primary)]"
                            }`}
                          >
                            {formatStopwatchFull(lap.splitMs)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-[var(--text-secondary)]">
                            {formatStopwatchFull(lap.totalMs)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: COUNTDOWN TIMER                                              */}
      {/* =================================================================== */}
      {activeTab === "countdown" && (
        <div className="flex flex-col gap-4">
          {/* Time Up Alert Banner */}
          {cdFinished && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#22C55E] bg-[#22C55E]/10 px-5 py-4"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[#22C55E]/40 bg-[#22C55E]/20 text-[#22C55E]">
                  <BellRing className="h-4 w-4" />
                </div>
                <div>
                  <div className="font-mono text-sm font-semibold text-[#22C55E]">
                    TIME_UP // 計時結束
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    倒數計時已歸零，點擊右側按鈕可立即停止提示音與關閉通知。
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCdDismissAlert}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#22C55E] px-4 py-2 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] cursor-pointer"
              >
                <BellOff className="h-3.5 w-3.5" />
                <span>停止提示</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left: Main Countdown Readout + Progress Bar */}
            <div className="wb-card flex flex-col justify-between rounded-lg p-6 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div className="font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  // COUNTDOWN_TIMER
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCdMuted((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                      cdMuted
                        ? "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-hover)]"
                    }`}
                  >
                    {cdMuted ? (
                      <>
                        <VolumeX className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        <span>已靜音</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5 text-[#22C55E]" />
                        <span>提示音開啟</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={playTerminalChime}
                    className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <BellRing className="h-3 w-3" />
                    <span>測試提示音</span>
                  </button>
                </div>
              </div>

              {/* Big Monospace Countdown Readout */}
              <div className="my-7 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-8 text-center">
                <div
                  className={`font-mono text-5xl font-semibold tracking-tight tabular-nums sm:text-6xl ${
                    cdFinished
                      ? "text-[#22C55E]"
                      : "text-[var(--text-primary)]"
                  }`}
                >
                  {formatCountdownDisplay(cdRemainingMs)}
                </div>

                {/* Linear Progress Bar */}
                <div className="mx-auto mt-6 max-w-md">
                  <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                    <span>REMAINING_PROGRESS</span>
                    <span className="text-[var(--text-secondary)]">
                      {cdProgressPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-card)]">
                    <div
                      className="h-full bg-[#22C55E] transition-[width] duration-100"
                      style={{ width: `${cdProgressPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Controls */}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCdStartPause}
                  disabled={!cdRunning && cdTotalMs === 0}
                  className={`inline-flex min-w-[124px] items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
                    cdRunning
                      ? "border border-[var(--border-hover)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--text-primary)]"
                      : "bg-[#22C55E] text-[#052E16] hover:bg-[#16A34A]"
                  }`}
                >
                  {cdRunning ? (
                    <>
                      <Pause className="h-4 w-4" />
                      <span>暫停</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      <span>
                        {cdRemainingMs > 0 && cdRemainingMs < cdTotalMs
                          ? "繼續"
                          : "開始倒數"}
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleCdReset}
                  disabled={!cdRunning && cdRemainingMs === cdTotalMs && !cdFinished}
                  className="inline-flex min-w-[96px] items-center justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>重設</span>
                </button>
              </div>
            </div>

            {/* Right: Duration Editor & Quick Presets */}
            <div className="flex flex-col gap-4 lg:col-span-5">
              <div className="wb-card rounded-lg p-5">
                <div className="font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  // SET_DURATION
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  輸入時、分、秒自訂倒數區間（計時進行中將鎖定編輯）。
                </p>

                <div className="mt-4 grid grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      HOURS (0-99)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      disabled={cdRunning}
                      value={cdHours}
                      onChange={(e) =>
                        applyCountdownDuration(
                          Number(e.target.value),
                          cdMinutes,
                          cdSeconds
                        )
                      }
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5 text-center font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums outline-none focus:border-[#22C55E] disabled:opacity-50"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      MIN (0-59)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      disabled={cdRunning}
                      value={cdMinutes}
                      onChange={(e) =>
                        applyCountdownDuration(
                          cdHours,
                          Number(e.target.value),
                          cdSeconds
                        )
                      }
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5 text-center font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums outline-none focus:border-[#22C55E] disabled:opacity-50"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      SEC (0-59)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      disabled={cdRunning}
                      value={cdSeconds}
                      onChange={(e) =>
                        applyCountdownDuration(
                          cdHours,
                          cdMinutes,
                          Number(e.target.value)
                        )
                      }
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5 text-center font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums outline-none focus:border-[#22C55E] disabled:opacity-50"
                    />
                  </label>
                </div>
              </div>

              <div className="wb-card rounded-lg p-5">
                <div className="font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  // QUICK_PRESETS
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {COUNTDOWN_PRESETS.map((preset) => {
                    const isSelected = cdTotalMs === preset.seconds * 1000;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleCdPreset(preset.seconds)}
                        className={`rounded-md border px-3 py-2.5 font-mono text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? "border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 border-t border-[var(--border-subtle)] pt-3 font-mono text-[10px] text-[var(--text-muted)]">
                  AUDIO_ENGINE: WEB_AUDIO_API (SYNTHESIZED_CHIME)
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: LIVE CLOCK                                                   */}
      {/* =================================================================== */}
      {activeTab === "clock" && (
        <div className="flex flex-col gap-4">
          {/* Hero Local Clock Card */}
          <div className="wb-card rounded-lg p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <span>// LOCAL_SYSTEM_CLOCK</span>
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                  {localTimeZone} ({utcOffsetStr})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* 12H / 24H Segmented Toggle */}
                <div className="inline-flex rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => setClockUse12Hour(false)}
                    className={`rounded px-2.5 py-1 transition-colors cursor-pointer ${
                      !clockUse12Hour
                        ? "bg-[#22C55E] font-semibold text-[#052E16]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    24H
                  </button>
                  <button
                    type="button"
                    onClick={() => setClockUse12Hour(true)}
                    className={`rounded px-2.5 py-1 transition-colors cursor-pointer ${
                      clockUse12Hour
                        ? "bg-[#22C55E] font-semibold text-[#052E16]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    12H
                  </button>
                </div>

                {/* Milliseconds Toggle */}
                <button
                  type="button"
                  onClick={() => setClockShowMs((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                    clockShowMs
                      ? "border-[#22C55E]/50 bg-[#22C55E]/15 text-[#22C55E]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                  }`}
                >
                  <span>.mmm 毫秒</span>
                </button>
              </div>
            </div>

            <div className="my-6 flex flex-wrap items-baseline justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-8">
              <span className="font-mono text-5xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums sm:text-7xl">
                {localClockParts ? localClockParts.time : "--:--:--"}
              </span>
              {clockShowMs && (
                <span className="font-mono text-2xl font-medium text-[#22C55E] tabular-nums sm:text-3xl">
                  {localClockParts ? localClockParts.millis : ".---"}
                </span>
              )}
              {localClockParts?.period && (
                <span className="ml-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-sm font-semibold text-[#22C55E]">
                  {localClockParts.period}
                </span>
              )}
            </div>

            {/* Bento Metadata Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
                <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                  LOCAL_DATE
                </div>
                <div className="mt-1.5 text-sm font-medium text-[var(--text-primary)]">
                  {formattedLocalDate}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    ISO_8601_UTC
                  </span>
                  <button
                    type="button"
                    disabled={!clockMounted}
                    onClick={() => void copyToClipboard(isoString, "iso")}
                    aria-label="複製 ISO-8601 時間字串"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedKey === "iso" ? (
                      <Check className="h-3 w-3 text-[#22C55E]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === "iso" ? "OK" : "COPY"}</span>
                  </button>
                </div>
                <div className="mt-1.5 truncate font-mono text-xs text-[var(--text-primary)] tabular-nums">
                  {isoString}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    UNIX_TIMESTAMP (SEC)
                  </span>
                  <button
                    type="button"
                    disabled={!clockMounted}
                    onClick={() => void copyToClipboard(unixSec, "unix-s")}
                    aria-label="複製 Unix 秒級時間戳"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedKey === "unix-s" ? (
                      <Check className="h-3 w-3 text-[#22C55E]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === "unix-s" ? "OK" : "COPY"}</span>
                  </button>
                </div>
                <div className="mt-1.5 font-mono text-sm font-semibold text-[#22C55E] tabular-nums">
                  {unixSec}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    UNIX_TIMESTAMP (MS)
                  </span>
                  <button
                    type="button"
                    disabled={!clockMounted}
                    onClick={() => void copyToClipboard(unixMs, "unix-ms")}
                    aria-label="複製 Unix 毫秒級時間戳"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedKey === "unix-ms" ? (
                      <Check className="h-3 w-3 text-[#22C55E]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === "unix-ms" ? "OK" : "COPY"}</span>
                  </button>
                </div>
                <div className="mt-1.5 font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                  {unixMs}
                </div>
              </div>
            </div>
          </div>

          {/* World Clock Bento Grid */}
          <div className="wb-card rounded-lg p-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2 font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                <Globe className="h-3.5 w-3.5 text-[#22C55E]" />
                <span>// WORLD_CLOCK_MATRIX</span>
              </div>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                INTL_DATETIME_FORMAT
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {WORLD_CLOCK_ZONES.map((item) => {
                const formatted =
                  clockMounted && clockNow
                    ? formatWorldZone(clockNow, item.zone, clockUse12Hour)
                    : null;

                return (
                  <div
                    key={item.zone}
                    className="wb-card-interactive rounded-md bg-[var(--bg-input)] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-[#22C55E]">
                        {item.code}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {formatted ? formatted.tzName : "--"}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                      {item.label}
                    </div>
                    <div className="mt-3 font-mono text-xl font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatted ? formatted.time : "--:--:--"}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-[var(--text-secondary)]">
                      {formatted ? formatted.dateStr : "--"}
                    </div>
                    <div className="mt-1.5 truncate font-mono text-[10px] text-[var(--text-muted)]">
                      {item.zone}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: RANDOM NUMBER GENERATOR                                      */}
      {/* =================================================================== */}
      {activeTab === "random" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Configuration & Output */}
          <div className="flex flex-col gap-4 lg:col-span-8">
            {/* Controls Card */}
            <div className="wb-card rounded-lg p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div className="font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  // CRYPTO_RANDOM_PARAMETERS
                </div>
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  CSPRNG // REJECTION_SAMPLING
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    MIN_VALUE (最小值)
                  </span>
                  <input
                    type="number"
                    step={1}
                    value={rngMinInput}
                    onChange={(e) => setRngMinInput(e.target.value)}
                    className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] tabular-nums outline-none focus:border-[#22C55E]"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    MAX_VALUE (最大值)
                  </span>
                  <input
                    type="number"
                    step={1}
                    value={rngMaxInput}
                    onChange={(e) => setRngMaxInput(e.target.value)}
                    className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] tabular-nums outline-none focus:border-[#22C55E]"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    COUNT (1-100)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    value={rngCountInput}
                    onChange={(e) => setRngCountInput(e.target.value)}
                    className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] tabular-nums outline-none focus:border-[#22C55E]"
                  />
                </label>
              </div>

              {/* Toggles + Generate Button */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rngAllowDuplicates}
                      onChange={(e) => setRngAllowDuplicates(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#22C55E] cursor-pointer"
                    />
                    <span>允許重複</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rngSortAsc}
                      onChange={(e) => setRngSortAsc(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#22C55E] cursor-pointer"
                    />
                    <span>遞增排序</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handleRngGenerate}
                  disabled={!rngValidation.valid}
                  className="inline-flex items-center gap-2 rounded-md bg-[#22C55E] px-5 py-2.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span>產生隨機數</span>
                </button>
              </div>

              {/* Validation Error */}
              {!rngValidation.valid && (
                <div className="mt-3 flex items-center gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{rngValidation.error}</span>
                </div>
              )}
            </div>

            {/* Result Terminal Card */}
            <div className="wb-card rounded-lg p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div className="font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  // OUTPUT_BUFFER
                </div>

                <button
                  type="button"
                  disabled={rngResults.length === 0}
                  onClick={() =>
                    void copyToClipboard(rngResults.join(", "), "rng-out")
                  }
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  {copiedKey === "rng-out" ? (
                    <>
                      <Check className="h-3 w-3 text-[#22C55E]" />
                      <span className="text-[#22C55E]">已複製結果</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>複製結果</span>
                    </>
                  )}
                </button>
              </div>

              {rngResults.length === 0 ? (
                <div className="mt-4 flex flex-col items-center justify-center rounded-md border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-14 text-center">
                  <Dices className="h-6 w-6 text-[var(--text-muted)]" />
                  <p className="mt-2.5 font-mono text-xs text-[var(--text-muted)]">
                    AWAITING_ENTROPY_REQUEST
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    設定區間與數量後點擊「產生隨機數」，將透過 Web Crypto API 生成無偏差整數。
                  </p>
                </div>
              ) : rngResults.length === 1 ? (
                <div className="mt-4 flex flex-col items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-12">
                  <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                    GENERATED_INTEGER
                  </div>
                  <div className="mt-2 break-all font-mono text-6xl font-bold tracking-tight text-[#22C55E] tabular-nums sm:text-7xl">
                    {rngResults[0]}
                  </div>
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 sm:grid-cols-4 md:grid-cols-5">
                    {rngResults.map((num, idx) => (
                      <div
                        key={`${idx}-${num}`}
                        className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 font-mono tabular-nums"
                      >
                        <span className="text-[10px] text-[var(--text-muted)]">
                          #{pad2(idx + 1)}
                        </span>
                        <span className="text-sm font-semibold text-[#22C55E]">
                          {num}
                        </span>
                      </div>
                    ))}
                  </div>

                  {rngStats && (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          MIN
                        </div>
                        <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                          {rngStats.minVal}
                        </div>
                      </div>
                      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          MAX
                        </div>
                        <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                          {rngStats.maxVal}
                        </div>
                      </div>
                      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          SUM
                        </div>
                        <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                          {rngStats.sum}
                        </div>
                      </div>
                      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          AVG
                        </div>
                        <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                          {rngStats.avg}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: Recent History (Last 10 Rolls) */}
          <div className="wb-card flex flex-col rounded-lg p-5 lg:col-span-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <div className="font-mono text-[11px] tracking-wider text-[var(--text-muted)]">
                  // RECENT_HISTORY
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  最近 {rngHistory.length} / 10 次紀錄
                </div>
              </div>

              <button
                type="button"
                disabled={rngHistory.length === 0}
                onClick={() => setRngHistory([])}
                className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>清除</span>
              </button>
            </div>

            {rngHistory.length === 0 ? (
              <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-md border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-12 text-center">
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  HISTORY_EMPTY
                </span>
                <span className="mt-1 text-xs text-[var(--text-secondary)]">
                  每次產生的結果都會保留於此（最多 10 筆）。
                </span>
              </div>
            ) : (
              <div className="mt-3 flex max-h-[460px] flex-col gap-2 overflow-y-auto">
                {rngHistory.map((item) => {
                  const joined = item.values.join(", ");
                  const copyId = `hist-${item.id}`;
                  return (
                    <div
                      key={item.id}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                        <span>
                          [{item.min}..{item.max}] x{item.count}
                          {!item.allowDuplicates ? " UNIQUE" : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          <span>{item.timestamp}</span>
                          <button
                            type="button"
                            onClick={() => void copyToClipboard(joined, copyId)}
                            aria-label="複製此筆歷史紀錄"
                            className="text-[var(--text-secondary)] hover:text-[#22C55E] cursor-pointer"
                          >
                            {copiedKey === copyId ? (
                              <Check className="h-3 w-3 text-[#22C55E]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </div>
                      <div className="mt-1.5 break-all font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums">
                        {joined}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </ToolShell>
  );
}

export default TimerUtils;
