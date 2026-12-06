"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  Copy,
  FileDiff,
  Hash,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";
import { computeTextDiff } from "@/lib/diff";

type SubTab = "counter" | "diff";
type DiffViewMode = "split" | "unified";

const SAMPLE_COUNTER_TEXT = `個人數位工作台（Digital Workbench）的設計原則：
1. 零跳轉操作：所有常用工具在單一畫面內原地切換，減少情境切換成本。
2. 純前端隱私：資料僅在 Local Browser 記憶體中運算，絕不經由外部伺服器。
3. Anti-AI 極簡視覺：移除多餘漸層與干擾元素，讓數據與內容成為焦點。

Built with Next.js App Router, TypeScript, and Tailwind CSS.`;

const SAMPLE_DIFF_LEFT = `// workbench.config.ts
export const config = {
  theme: "dark",
  sidebarWidth: 240,
  executionMode: "cloud",
  shortcuts: {
    commandPalette: "Ctrl+P",
  },
  modules: ["pdf", "image", "text"],
};`;

const SAMPLE_DIFF_RIGHT = `// workbench.config.ts
export const config = {
  theme: "dark",
  sidebarWidth: 250,
  executionMode: "LOCAL_EXECUTION",
  shortcuts: {
    commandPalette: "Cmd/Ctrl+K",
  },
  modules: ["pdf", "image", "audio", "text"],
  persistLastTool: true,
};`;

function analyzeText(text: string) {
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;

  const englishMatches = text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g);
  const englishWords = englishMatches ? englishMatches.length : 0;

  const totalWithSpaces = text.length;
  const totalWithoutSpaces = text.replace(/\s/g, "").length;
  const lines = text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length;

  // Reading speed heuristic: ~300 CJK chars/min, ~200 English words/min
  const rawMinutes = cjkCount / 300 + englishWords / 200;
  const totalSeconds =
    cjkCount === 0 && englishWords === 0 && totalWithoutSpaces === 0
      ? 0
      : Math.max(1, Math.round(rawMinutes * 60));

  let readingTime = "0s";
  if (totalSeconds > 0 && totalSeconds < 60) {
    readingTime = `${totalSeconds}s`;
  } else if (totalSeconds >= 60) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    readingTime = secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }

  return {
    cjkCount,
    englishWords,
    totalWithSpaces,
    totalWithoutSpaces,
    lines,
    readingTime,
  };
}

export function TextProcessorTool() {
  const [activeTab, setActiveTab] = useState<SubTab>("counter");

  // Word Counter state
  const [text, setText] = useState(SAMPLE_COUNTER_TEXT);
  const [copied, setCopied] = useState(false);

  // Diff state
  const [leftText, setLeftText] = useState(SAMPLE_DIFF_LEFT);
  const [rightText, setRightText] = useState(SAMPLE_DIFF_RIGHT);
  const [diffMode, setDiffMode] = useState<DiffViewMode>("split");

  const stats = useMemo(() => analyzeText(text), [text]);
  const diffResult = useMemo(
    () => computeTextDiff(leftText, rightText),
    [leftText, rightText]
  );

  const handleCopyText = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleSwapDiff = () => {
    setLeftText(rightText);
    setRightText(leftText);
  };

  const tabSwitcher = (
    <div
      role="tablist"
      aria-label="字數與文本比較子功能"
      className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "counter"}
        onClick={() => setActiveTab("counter")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "counter"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Hash className="h-3.5 w-3.5" />
        <span>字數計算</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "diff"}
        onClick={() => setActiveTab("diff")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "diff"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <FileDiff className="h-3.5 w-3.5" />
        <span>文本比較 (Diff)</span>
      </button>
    </div>
  );

  return (
    <ToolShell
      category="文字與工具"
      title="字數與文本比較"
      description="即時中英文字數統計與閱讀時間分析，以及左右雙欄文本差異比較（Diff）。"
      headerRight={tabSwitcher}
    >
      {activeTab === "counter" ? (
        <div className="space-y-4">
          {/* Stats Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="中文字數" code="CJK_CHARS" value={stats.cjkCount} />
            <StatCard
              label="英文單字"
              code="EN_WORDS"
              value={stats.englishWords}
            />
            <StatCard
              label="總字元（含空白）"
              code="CHARS_ALL"
              value={stats.totalWithSpaces}
            />
            <StatCard
              label="總字元（不含空白）"
              code="CHARS_NO_WS"
              value={stats.totalWithoutSpaces}
            />
            <StatCard label="總行數" code="LINES" value={stats.lines} />
            <StatCard
              label="預估閱讀時間"
              code="READ_TIME"
              value={stats.readingTime}
              accent
            />
          </div>

          {/* Text Input Panel */}
          <div className="wb-card overflow-hidden rounded-lg">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                輸入文本
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setText(SAMPLE_COUNTER_TEXT)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>範例</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyText}
                  disabled={!text}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-[#22C55E]" />
                      <span className="text-[#22C55E]">已複製</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>複製</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setText("")}
                  disabled={!text}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>清空</span>
                </button>
              </div>
            </div>

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="在此貼上或輸入任意中文、英文或程式碼文本，上方數據將即時更新..."
              rows={13}
              className="block w-full resize-y bg-[var(--bg-input)] p-4 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Diff Toolbar */}
          <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span className="font-sans text-xs font-medium text-[var(--text-secondary)]">差異統計</span>
              <span
                className="rounded px-2 py-0.5 font-medium"
                style={{
                  backgroundColor: "var(--diff-add-bg)",
                  color: "var(--diff-add-text)",
                }}
              >
                +{diffResult.stats.added} 新增
              </span>
              <span
                className="rounded px-2 py-0.5 font-medium"
                style={{
                  backgroundColor: "var(--diff-del-bg)",
                  color: "var(--diff-del-text)",
                }}
              >
                -{diffResult.stats.deleted} 刪除
              </span>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                ={diffResult.stats.unchanged} 相同
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setDiffMode("split")}
                  className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                    diffMode === "split"
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                  }`}
                >
                  SPLIT
                </button>
                <button
                  type="button"
                  onClick={() => setDiffMode("unified")}
                  className={`rounded px-2 py-1 transition-colors cursor-pointer ${
                    diffMode === "unified"
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                  }`}
                >
                  UNIFIED
                </button>
              </div>

              <button
                type="button"
                onClick={handleSwapDiff}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ArrowLeftRight className="h-3 w-3" />
                <span>對調</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLeftText(SAMPLE_DIFF_LEFT);
                  setRightText(SAMPLE_DIFF_RIGHT);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                <span>範例</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLeftText("");
                  setRightText("");
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>清空</span>
              </button>
            </div>
          </div>

          {/* Two-Column Input Editors */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="wb-card overflow-hidden rounded-lg">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 font-mono text-[11px]">
                <span className="font-sans text-xs font-medium text-[var(--text-secondary)]">
                  原始文本
                </span>
                <span className="text-[var(--text-muted)]">
                  {leftText === ""
                    ? 0
                    : leftText.split(/\r\n|\r|\n/).length}{" "}
                  LINES
                </span>
              </div>
              <textarea
                value={leftText}
                onChange={(e) => setLeftText(e.target.value)}
                placeholder="輸入或貼上原始文本..."
                rows={8}
                spellCheck={false}
                className="block w-full resize-y bg-[var(--bg-input)] p-3.5 font-mono text-xs leading-6 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>

            <div className="wb-card overflow-hidden rounded-lg">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 font-mono text-[11px]">
                <span className="font-sans text-xs font-medium text-[var(--text-secondary)]">
                  修改後文本
                </span>
                <span className="text-[var(--text-muted)]">
                  {rightText === ""
                    ? 0
                    : rightText.split(/\r\n|\r|\n/).length}{" "}
                  LINES
                </span>
              </div>
              <textarea
                value={rightText}
                onChange={(e) => setRightText(e.target.value)}
                placeholder="輸入或貼上修改後的文本..."
                rows={8}
                spellCheck={false}
                className="block w-full resize-y bg-[var(--bg-input)] p-3.5 font-mono text-xs leading-6 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>
          </div>

          {/* Real-time Highlighted Diff Output */}
          <div className="wb-card overflow-hidden rounded-lg">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5 text-xs text-[var(--text-muted)]">
              <span className="font-medium text-[var(--text-secondary)]">
                比對結果（{diffMode === "split" ? "左右對照" : "統一檢視"}）
              </span>
              <span className="font-mono text-[11px]">
                {diffResult.stats.added === 0 && diffResult.stats.deleted === 0
                  ? "無差異"
                  : "已標示差異"}
              </span>
            </div>

            {leftText === "" && rightText === "" ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                請在上方左右欄輸入文本以即時比較差異
              </div>
            ) : diffMode === "split" ? (
              <div className="overflow-x-auto bg-[var(--bg-input)] font-mono text-xs leading-6">
                <div className="min-w-[640px] divide-y divide-[var(--border-subtle)]/50">
                  {diffResult.sideBySide.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-2 divide-x divide-[var(--border-subtle)]">
                      {/* Left Side (Original / Deletions) */}
                      <div
                        className="flex min-w-0"
                        style={
                          row.left.type === "del"
                            ? { backgroundColor: "var(--diff-del-bg)" }
                            : undefined
                        }
                      >
                        <span className="w-10 shrink-0 select-none border-r border-[var(--border-subtle)]/60 px-2 py-0.5 text-right text-[11px] text-[var(--text-muted)]">
                          {row.left.lineNo ?? ""}
                        </span>
                        <span className="w-5 shrink-0 select-none py-0.5 text-center text-[11px] text-[var(--text-muted)]">
                          {row.left.type === "del" ? "-" : " "}
                        </span>
                        <div className="min-w-0 flex-1 whitespace-pre-wrap break-all py-0.5 pr-3">
                          {row.left.type === "empty" ? (
                            <span className="select-none text-transparent">.</span>
                          ) : (
                            row.left.tokens.map((tok, tIdx) => (
                              <span
                                key={tIdx}
                                style={
                                  tok.type === "del"
                                    ? {
                                        backgroundColor: "var(--diff-del-inline)",
                                        color: "var(--diff-del-text)",
                                      }
                                    : undefined
                                }
                                className={
                                  tok.type === "del" ? "rounded-xs px-0.5" : ""
                                }
                              >
                                {tok.value}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Right Side (Modified / Additions) */}
                      <div
                        className="flex min-w-0"
                        style={
                          row.right.type === "add"
                            ? { backgroundColor: "var(--diff-add-bg)" }
                            : undefined
                        }
                      >
                        <span className="w-10 shrink-0 select-none border-r border-[var(--border-subtle)]/60 px-2 py-0.5 text-right text-[11px] text-[var(--text-muted)]">
                          {row.right.lineNo ?? ""}
                        </span>
                        <span className="w-5 shrink-0 select-none py-0.5 text-center text-[11px] text-[var(--text-muted)]">
                          {row.right.type === "add" ? "+" : " "}
                        </span>
                        <div className="min-w-0 flex-1 whitespace-pre-wrap break-all py-0.5 pr-3">
                          {row.right.type === "empty" ? (
                            <span className="select-none text-transparent">.</span>
                          ) : (
                            row.right.tokens.map((tok, tIdx) => (
                              <span
                                key={tIdx}
                                style={
                                  tok.type === "add"
                                    ? {
                                        backgroundColor: "var(--diff-add-inline)",
                                        color: "var(--diff-add-text)",
                                      }
                                    : undefined
                                }
                                className={
                                  tok.type === "add" ? "rounded-xs px-0.5" : ""
                                }
                              >
                                {tok.value}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto bg-[var(--bg-input)] font-mono text-xs leading-6">
                <div className="divide-y divide-[var(--border-subtle)]/40">
                  {diffResult.unified.map((line, idx) => (
                    <div
                      key={idx}
                      className="flex min-w-0"
                      style={
                        line.type === "add"
                          ? {
                              backgroundColor: "var(--diff-add-bg)",
                              color: "var(--diff-add-text)",
                            }
                          : line.type === "del"
                            ? {
                                backgroundColor: "var(--diff-del-bg)",
                                color: "var(--diff-del-text)",
                              }
                            : undefined
                      }
                    >
                      <span className="w-10 shrink-0 select-none border-r border-[var(--border-subtle)]/60 px-2 py-0.5 text-right text-[11px] text-[var(--text-muted)]">
                        {line.oldLineNo ?? ""}
                      </span>
                      <span className="w-10 shrink-0 select-none border-r border-[var(--border-subtle)]/60 px-2 py-0.5 text-right text-[11px] text-[var(--text-muted)]">
                        {line.newLineNo ?? ""}
                      </span>
                      <span className="w-6 shrink-0 select-none py-0.5 text-center text-[11px]">
                        {line.type === "add"
                          ? "+"
                          : line.type === "del"
                            ? "-"
                            : " "}
                      </span>
                      <div className="min-w-0 flex-1 whitespace-pre-wrap break-all py-0.5 pr-4">
                        {line.text || " "}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </ToolShell>
  );
}

interface StatCardProps {
  label: string;
  code: string;
  value: number | string;
  accent?: boolean;
}

function StatCard({ label, code, value, accent = false }: StatCardProps) {
  return (
    <div className="wb-card rounded-lg p-3.5">
      <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
        {code}
      </div>
      <div
        className={`mt-2 font-mono text-2xl font-semibold tracking-tight ${
          accent ? "text-[#22C55E]" : "text-[var(--text-primary)]"
        }`}
      >
        {typeof value === "number" ? value.toLocaleString() : value}
      </div>
      <div className="mt-1 text-xs text-[var(--text-secondary)]">{label}</div>
    </div>
  );
}
