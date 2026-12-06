"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Bold,
  Check,
  Code,
  Copy,
  Download,
  FileCode2,
  FileDiff,
  FileText,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Link2,
  Printer,
  Sparkles,
  Table,
  Terminal,
  Trash2,
} from "lucide-react";
import { marked } from "marked";
import { ToolShell } from "@/components/tools/ToolShell";
import { computeTextDiff } from "@/lib/diff";

type SubTab = "counter" | "diff" | "markdown";
type DiffViewMode = "split" | "unified";
type MarkdownAction =
  | "h1"
  | "h2"
  | "h3"
  | "bold"
  | "inlineCode"
  | "codeBlock"
  | "table"
  | "link";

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

const SAMPLE_MARKDOWN_TEXT = `# Shark Hub // 工程技術規格文件

> 所有工具皆於瀏覽器本地端執行（\`LOCAL_EXECUTION\`），不將任何原始內容傳送至外部伺服器。

## 1. 核心架構原則

- **零跳轉工作流**：在單一工作台視窗內切換字數統計、Diff 比對與 Markdown 編寫。
- **即時渲染引擎**：使用 \`marked\` GFM 解析器同步輸出結構化 HTML。
- **向量列印匯出**：透過獨立 Print Iframe 生成可選取文字的乾淨 PDF 文件。

## 2. 範例程式碼

\`\`\`ts
interface WorkbenchModule {
  code: string;
  mode: "LOCAL_EXECUTION";
  ready: boolean;
}

export function createModule(code: string): WorkbenchModule {
  return { code, mode: "LOCAL_EXECUTION", ready: true };
}
\`\`\`

## 3. 模組狀態總覽

| 模組代碼 | 功能名稱 | 執行環境 | 狀態 |
| :--- | :--- | :--- | :--- |
| \`MOD_08A\` | 字數計算 | Client Memory | READY |
| \`MOD_08B\` | 文本比較 (Diff) | Client Memory | READY |
| \`MOD_08C\` | Markdown 編輯器 | Client Memory | READY |
`;

const MARKDOWN_PREVIEW_STYLES = `
.shark-md-preview {
  color: var(--text-primary);
  font-size: 0.875rem;
  line-height: 1.7;
  word-wrap: break-word;
}
.shark-md-preview > :first-child {
  margin-top: 0;
}
.shark-md-preview > :last-child {
  margin-bottom: 0;
}
.shark-md-preview h1,
.shark-md-preview h2,
.shark-md-preview h3,
.shark-md-preview h4,
.shark-md-preview h5,
.shark-md-preview h6 {
  color: var(--text-primary);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.015em;
  margin-top: 1.5em;
  margin-bottom: 0.6em;
}
.shark-md-preview h1 {
  font-size: 1.5rem;
  padding-bottom: 0.4em;
  border-bottom: 1px solid var(--border-subtle);
}
.shark-md-preview h2 {
  font-size: 1.2rem;
  padding-bottom: 0.3em;
  border-bottom: 1px solid var(--border-subtle);
}
.shark-md-preview h3 {
  font-size: 1.025rem;
}
.shark-md-preview h4 {
  font-size: 0.925rem;
}
.shark-md-preview p {
  margin: 0.7em 0;
  color: var(--text-secondary);
}
.shark-md-preview strong {
  color: var(--text-primary);
  font-weight: 600;
}
.shark-md-preview a {
  color: #22C55E;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.shark-md-preview a:hover {
  opacity: 0.85;
}
.shark-md-preview ul,
.shark-md-preview ol {
  margin: 0.7em 0;
  padding-left: 1.5em;
  color: var(--text-secondary);
}
.shark-md-preview ul {
  list-style-type: disc;
}
.shark-md-preview ol {
  list-style-type: decimal;
}
.shark-md-preview li {
  margin: 0.25em 0;
}
.shark-md-preview li > p {
  margin: 0.25em 0;
}
.shark-md-preview blockquote {
  margin: 0.9em 0;
  padding: 0.55em 0.95em;
  border-left: 3px solid #22C55E;
  background-color: var(--bg-elevated);
  border-radius: 0 0.375rem 0.375rem 0;
  color: var(--text-secondary);
}
.shark-md-preview blockquote p {
  margin: 0.2em 0;
}
.shark-md-preview code {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  font-size: 0.8em;
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: 0.25rem;
  padding: 0.12em 0.38em;
  color: var(--text-primary);
}
.shark-md-preview pre {
  margin: 0.9em 0;
  padding: 0.85rem 1rem;
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: 0.5rem;
  overflow-x: auto;
}
.shark-md-preview pre code {
  display: block;
  background-color: transparent;
  border: 0;
  padding: 0;
  font-size: 0.78rem;
  line-height: 1.6;
  color: var(--text-primary);
}
.shark-md-preview table {
  width: 100%;
  border-collapse: collapse;
  margin: 1em 0;
  font-size: 0.8125rem;
  display: table;
}
.shark-md-preview th,
.shark-md-preview td {
  border: 1px solid var(--border-subtle);
  padding: 0.5rem 0.75rem;
  text-align: left;
  vertical-align: top;
}
.shark-md-preview th {
  background-color: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 600;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  font-size: 0.75rem;
}
.shark-md-preview td {
  color: var(--text-secondary);
}
.shark-md-preview hr {
  border: 0;
  border-top: 1px solid var(--border-subtle);
  margin: 1.4em 0;
}
.shark-md-preview img {
  max-width: 100%;
  border-radius: 0.375rem;
  border: 1px solid var(--border-subtle);
}
`;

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

  // Markdown Editor state
  const [markdownText, setMarkdownText] = useState(SAMPLE_MARKDOWN_TEXT);
  const [copiedHtml, setCopiedHtml] = useState(false);
  const mdTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const stats = useMemo(() => analyzeText(text), [text]);
  const diffResult = useMemo(
    () => computeTextDiff(leftText, rightText),
    [leftText, rightText]
  );
  const renderedHtml = useMemo(
    () =>
      marked.parse(markdownText, {
        async: false,
        gfm: true,
        breaks: true,
      }) as string,
    [markdownText]
  );
  const markdownLineCount = useMemo(
    () => (markdownText === "" ? 0 : markdownText.split(/\r\n|\r|\n/).length),
    [markdownText]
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

  const handleInsertMarkdown = (action: MarkdownAction) => {
    const el = mdTextareaRef.current;
    const value = markdownText;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const selected = value.slice(start, end);
    const before = value.slice(0, start);
    const after = value.slice(end);
    const needsLeadingNewline = before.length > 0 && !before.endsWith("\n");

    let inserted = "";
    let selectFrom = start;
    let selectTo = start;

    switch (action) {
      case "h1":
      case "h2":
      case "h3": {
        const prefix =
          action === "h1" ? "# " : action === "h2" ? "## " : "### ";
        const lead = needsLeadingNewline ? "\n" : "";
        const content = selected || "標題文字";
        inserted = `${lead}${prefix}${content}`;
        selectFrom = start + lead.length + prefix.length;
        selectTo = selectFrom + content.length;
        break;
      }
      case "bold": {
        const content = selected || "粗體文字";
        inserted = `**${content}**`;
        selectFrom = start + 2;
        selectTo = selectFrom + content.length;
        break;
      }
      case "inlineCode": {
        const content = selected || "code";
        inserted = `\`${content}\``;
        selectFrom = start + 1;
        selectTo = selectFrom + content.length;
        break;
      }
      case "codeBlock": {
        const lead = needsLeadingNewline ? "\n" : "";
        const trail = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
        const content = selected || 'const status = "READY";';
        const openFence = "```ts\n";
        inserted = `${lead}${openFence}${content}\n\`\`\`${trail}`;
        selectFrom = start + lead.length + openFence.length;
        selectTo = selectFrom + content.length;
        break;
      }
      case "table": {
        const lead =
          before.length === 0
            ? ""
            : before.endsWith("\n\n")
              ? ""
              : before.endsWith("\n")
                ? "\n"
                : "\n\n";
        const trail = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
        const template =
          "| 欄位一 | 欄位二 | 欄位三 |\n| :--- | :--- | :--- |\n| 內容 A | 內容 B | 內容 C |";
        inserted = `${lead}${template}${trail}`;
        selectFrom = start + lead.length + 2;
        selectTo = selectFrom + 3;
        break;
      }
      case "link": {
        const label = selected || "連結文字";
        const url = "https://example.com";
        inserted = `[${label}](${url})`;
        selectFrom = start + label.length + 3;
        selectTo = selectFrom + url.length;
        break;
      }
    }

    const nextValue = `${before}${inserted}${after}`;
    setMarkdownText(nextValue);

    requestAnimationFrame(() => {
      if (!mdTextareaRef.current) return;
      mdTextareaRef.current.focus();
      mdTextareaRef.current.setSelectionRange(selectFrom, selectTo);
    });
  };

  const handleCopyHtml = async () => {
    if (!markdownText.trim()) return;
    try {
      await navigator.clipboard.writeText(renderedHtml);
      setCopiedHtml(true);
      setTimeout(() => setCopiedHtml(false), 1600);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleDownloadMd = () => {
    if (!markdownText) return;
    const blob = new Blob([markdownText], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "document.md";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    if (!markdownText.trim()) return;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    document.body.appendChild(iframe);

    const printDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!printDoc) {
      document.body.removeChild(iframe);
      return;
    }

    const printHtml = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <title>Shark Hub — Markdown Document</title>
  <style>
    @page {
      margin: 18mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 0;
      color: #111827;
      background: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif;
      font-size: 13.5px;
      line-height: 1.7;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    h1, h2, h3, h4, h5, h6 {
      color: #09090b;
      font-weight: 700;
      line-height: 1.3;
      margin-top: 1.4em;
      margin-bottom: 0.6em;
      page-break-after: avoid;
      break-after: avoid;
    }
    h1 {
      font-size: 22px;
      margin-top: 0;
      padding-bottom: 0.35em;
      border-bottom: 1.5px solid #d4d4d8;
    }
    h2 {
      font-size: 17px;
      padding-bottom: 0.25em;
      border-bottom: 1px solid #e4e4e7;
    }
    h3 { font-size: 14.5px; }
    p { margin: 0.65em 0; }
    a { color: #15803d; text-decoration: underline; }
    ul, ol { margin: 0.65em 0; padding-left: 1.6em; }
    li { margin: 0.25em 0; }
    blockquote {
      margin: 0.9em 0;
      padding: 0.5em 0.9em;
      border-left: 3px solid #22c55e;
      background: #f4f4f5;
      color: #3f3f46;
    }
    blockquote p { margin: 0.25em 0; }
    code {
      font-family: ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      background: #f4f4f5;
      border: 1px solid #e4e4e7;
      border-radius: 3px;
      padding: 0.1em 0.35em;
      color: #18181b;
    }
    pre {
      margin: 0.9em 0;
      padding: 12px 14px;
      background: #f4f4f5;
      border: 1px solid #d4d4d8;
      border-radius: 6px;
      overflow-x: auto;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    pre code {
      background: transparent;
      border: 0;
      padding: 0;
      font-size: 11.5px;
      line-height: 1.55;
      white-space: pre-wrap;
      word-break: break-word;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1em 0;
      font-size: 12.5px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    th, td {
      border: 1px solid #d4d4d8;
      padding: 7px 10px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f4f4f5;
      font-weight: 600;
      color: #09090b;
    }
    hr {
      border: 0;
      border-top: 1px solid #d4d4d8;
      margin: 1.4em 0;
    }
  </style>
</head>
<body>${renderedHtml}</body>
</html>`;

    printDoc.open();
    printDoc.write(printHtml);
    printDoc.close();

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }

    win.addEventListener("afterprint", cleanup, { once: true });

    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } finally {
        setTimeout(cleanup, 1000);
      }
    }, 50);
  };

  const tabSwitcher = (
    <div
      role="tablist"
      aria-label="文字處理子功能"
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
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "markdown"}
        onClick={() => setActiveTab("markdown")}
        className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          activeTab === "markdown"
            ? "bg-[#22C55E] font-semibold text-[#052E16]"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <FileCode2 className="h-3.5 w-3.5" />
        <span>Markdown 編輯器</span>
      </button>
    </div>
  );

  return (
    <ToolShell
      code="MOD_08"
      category="TEXT_&_UTILS"
      title="文字處理"
      description="即時字數統計與閱讀時間分析、左右雙欄文本差異比較，以及 Markdown 即時雙欄編輯與 HTML / .md / PDF 匯出。"
      status="READY"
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
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                // INPUT_BUFFER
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
      ) : activeTab === "diff" ? (
        <div className="space-y-4">
          {/* Diff Toolbar */}
          <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span className="text-[var(--text-muted)]">// DIFF_SUMMARY</span>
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
                <span className="text-[var(--text-secondary)]">
                  ORIGINAL // 原始文本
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
                <span className="text-[var(--text-secondary)]">
                  MODIFIED // 修改後文本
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
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2.5 font-mono text-[11px] text-[var(--text-muted)]">
              <span>// DIFF_OUTPUT ({diffMode.toUpperCase()})</span>
              <span>
                {diffResult.stats.added === 0 && diffResult.stats.deleted === 0
                  ? "NO_CHANGES"
                  : "HIGHLIGHTED"}
              </span>
            </div>

            {leftText === "" && rightText === "" ? (
              <div className="px-4 py-10 text-center font-mono text-xs text-[var(--text-muted)]">
                [EMPTY_INPUT // 請在上方左右欄輸入文本以即時比較差異]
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
      ) : (
        <div className="space-y-4">
          <style>{MARKDOWN_PREVIEW_STYLES}</style>

          {/* Markdown Top Action Bar */}
          <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="text-[var(--text-muted)]">
                // MARKDOWN_STUDIO
              </span>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                GFM_ENABLED
              </span>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                {markdownLineCount} LINES · {markdownText.length.toLocaleString()}{" "}
                CHARS
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyHtml}
                disabled={!markdownText.trim()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                {copiedHtml ? (
                  <>
                    <Check className="h-3 w-3 text-[#22C55E]" />
                    <span className="text-[#22C55E]">已複製 HTML</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>複製 HTML</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadMd}
                disabled={!markdownText}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span>下載 .md</span>
              </button>

              <button
                type="button"
                onClick={handleExportPdf}
                disabled={!markdownText.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#22C55E] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#052E16] transition-opacity hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Printer className="h-3 w-3" />
                <span>匯出 PDF</span>
              </button>
            </div>
          </div>

          {/* Split-Pane Editor & Preview */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Left Pane: Monospace Markdown Editor */}
            <div className="wb-card flex flex-col overflow-hidden rounded-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 font-mono text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Terminal className="h-3 w-3 text-[#22C55E]" />
                  <span>MARKDOWN_SOURCE // 原始碼</span>
                </span>
                <span className="text-[var(--text-muted)]">
                  {markdownLineCount} LINES · {markdownText.length} CHARS
                </span>
              </div>

              {/* Shortcut Insertion Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("h1")}
                    title="插入一級標題 (# )"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Heading1 className="h-3 w-3" />
                    <span>H1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("h2")}
                    title="插入二級標題 (## )"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Heading2 className="h-3 w-3" />
                    <span>H2</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("h3")}
                    title="插入三級標題 (### )"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Heading3 className="h-3 w-3" />
                    <span>H3</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("bold")}
                    title="粗體 (**text**)"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Bold className="h-3 w-3" />
                    <span>粗體</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("inlineCode")}
                    title="行內程式碼 (`code`)"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Code className="h-3 w-3" />
                    <span>行內碼</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("codeBlock")}
                    title="程式碼區塊 (```ts)"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <FileCode2 className="h-3 w-3" />
                    <span>程式碼區塊</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("table")}
                    title="插入 Markdown 表格"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Table className="h-3 w-3" />
                    <span>表格</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertMarkdown("link")}
                    title="插入連結 ([text](url))"
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Link2 className="h-3 w-3" />
                    <span>連結</span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMarkdownText(SAMPLE_MARKDOWN_TEXT)}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>範例</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMarkdownText("")}
                    disabled={!markdownText}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清空</span>
                  </button>
                </div>
              </div>

              <textarea
                ref={mdTextareaRef}
                value={markdownText}
                onChange={(e) => setMarkdownText(e.target.value)}
                placeholder="在此輸入 Markdown 語法，右側將即時同步預覽..."
                spellCheck={false}
                className="block min-h-[520px] w-full flex-1 resize-y bg-[var(--bg-input)] p-4 font-mono text-xs leading-6 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>

            {/* Right Pane: Real-Time Rendered Preview */}
            <div className="wb-card flex flex-col overflow-hidden rounded-lg">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 font-mono text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <FileText className="h-3 w-3 text-[#22C55E]" />
                  <span>LIVE_PREVIEW // 即時預覽</span>
                </span>
                <span className="text-[var(--text-muted)]">
                  {markdownText.trim() ? "SYNCED" : "EMPTY"}
                </span>
              </div>

              <div className="min-h-[520px] flex-1 overflow-auto bg-[var(--bg-card)] p-5">
                {markdownText.trim() ? (
                  <article
                    className="shark-md-preview"
                    dangerouslySetInnerHTML={{ __html: renderedHtml }}
                  />
                ) : (
                  <div className="flex h-full min-h-[440px] items-center justify-center font-mono text-xs text-[var(--text-muted)]">
                    [EMPTY_DOCUMENT // 在左側輸入 Markdown 即可即時渲染預覽]
                  </div>
                )}
              </div>
            </div>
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
