"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Dices,
  Shuffle,
  Trash2,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

interface RandomHistoryEntry {
  id: string;
  timestamp: string;
  min: number;
  max: number;
  count: number;
  allowDuplicates: boolean;
  values: number[];
}

function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, "0");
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

export function RandomGenerator() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [rngMinInput, setRngMinInput] = useState("1");
  const [rngMaxInput, setRngMaxInput] = useState("100");
  const [rngCountInput, setRngCountInput] = useState("1");
  const [rngAllowDuplicates, setRngAllowDuplicates] = useState(true);
  const [rngSortAsc, setRngSortAsc] = useState(false);
  const [rngResults, setRngResults] = useState<number[]>([]);
  const [rngHistory, setRngHistory] = useState<RandomHistoryEntry[]>([]);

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

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const rngValidation = useMemo(() => {
    const trimmedMin = rngMinInput.trim();
    const trimmedMax = rngMaxInput.trim();
    const trimmedCount = rngCountInput.trim();

    if (trimmedMin === "" || trimmedMax === "" || trimmedCount === "") {
      return {
        valid: false as const,
        error: "請輸入完整的最小值、最大值與產生數量。",
      };
    }

    const min = Number(trimmedMin);
    const max = Number(trimmedMax);
    const count = Number(trimmedCount);

    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
      return {
        valid: false as const,
        error: "最小值與最大值必須為有效整數。",
      };
    }
    if (!Number.isSafeInteger(count) || count < 1 || count > 100) {
      return {
        valid: false as const,
        error: "產生數量必須介於 1 至 100 之間。",
      };
    }
    if (min > max) {
      return {
        valid: false as const,
        error: "最小值不可大於最大值 (min <= max)。",
      };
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

  return (
    <ToolShell
      category="文字與工具"
      title="隨機數字"
      description="採用 Web Crypto API 拒絕採樣演算法的加密級無偏差隨機整數產生器，支援批次抽樣與歷史紀錄。"
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Configuration & Output */}
        <div className="flex flex-col gap-4 lg:col-span-8">
          {/* Controls Card */}
          <div className="wb-card rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                參數設定
              </div>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                CSPRNG · Web Crypto API
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs text-[var(--text-muted)]">
                  最小值 (Min)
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
                <span className="text-xs text-[var(--text-muted)]">
                  最大值 (Max)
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
                <span className="text-xs text-[var(--text-muted)]">
                  產生數量 (1–100)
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

          {/* Result Card */}
          <div className="wb-card rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                產生結果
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
                <p className="mt-2.5 text-xs font-medium text-[var(--text-muted)]">
                  尚未產生隨機數
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  設定區間與數量後點擊「產生隨機數」，將透過 Web Crypto API 生成無偏差整數。
                </p>
              </div>
            ) : rngResults.length === 1 ? (
              <div className="mt-4 flex flex-col items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 py-12">
                <div className="text-xs text-[var(--text-muted)]">
                  產生整數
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
                      <div className="text-[11px] text-[var(--text-muted)]">
                        最小值
                      </div>
                      <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        {rngStats.minVal}
                      </div>
                    </div>
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                      <div className="text-[11px] text-[var(--text-muted)]">
                        最大值
                      </div>
                      <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        {rngStats.maxVal}
                      </div>
                    </div>
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                      <div className="text-[11px] text-[var(--text-muted)]">
                        總和
                      </div>
                      <div className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        {rngStats.sum}
                      </div>
                    </div>
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                      <div className="text-[11px] text-[var(--text-muted)]">
                        平均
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
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                最近紀錄
              </div>
              <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                最近 {rngHistory.length} / 10 次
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
              <span className="text-xs font-medium text-[var(--text-muted)]">
                尚無紀錄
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
                        {!item.allowDuplicates ? " 不重複" : ""}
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
    </ToolShell>
  );
}

export default RandomGenerator;
