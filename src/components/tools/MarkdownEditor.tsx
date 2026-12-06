"use client";

import { useMemo, useRef, useState } from "react";
import {
  Bold,
  Check,
  Code,
  Copy,
  Download,
  FileCode2,
  FileText,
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

type MarkdownAction =
  | "h1"
  | "h2"
  | "h3"
  | "bold"
  | "inlineCode"
  | "codeBlock"
  | "table"
  | "link";

const SAMPLE_MARKDOWN_TEXT = `# Shark Hub 技術筆記範例

> 所有內容皆於瀏覽器本地端處理，不將任何資料傳送至外部伺服器。

## 1. 核心功能

- **即時雙欄預覽**：支援 GitHub Flavored Markdown (GFM) 語法即時渲染。
- **快捷插入工具列**：一鍵插入標題、粗體、程式碼區塊、表格與連結。
- **多格式匯出**：支援複製 HTML、下載 \`.md\` 原始檔與乾淨排版的 PDF 列印匯出。

## 2. 範例程式碼

\`\`\`ts
interface DocumentStats {
  lines: number;
  chars: number;
}

export function countDocument(content: string): DocumentStats {
  const lines = content === "" ? 0 : content.split(/\\r\\n|\\r|\\n/).length;
  return { lines, chars: content.length };
}
\`\`\`

## 3. 語法對照表

| 功能 | 語法 | 說明 |
| :--- | :--- | :--- |
| 粗體 | \`**文字**\` | 強調重點內容 |
| 行內碼 | \`\\\`code\\\`\` | 標記程式碼片段 |
| 連結 | \`[名稱](網址)\` | 建立超連結 |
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

export function MarkdownEditor() {
  const [markdownText, setMarkdownText] = useState(SAMPLE_MARKDOWN_TEXT);
  const [copiedHtml, setCopiedHtml] = useState(false);
  const mdTextareaRef = useRef<HTMLTextAreaElement | null>(null);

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
        const content = selected || 'const status = "ok";';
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

  return (
    <ToolShell
      category="文字與工具"
      title="Markdown 編輯器"
      description="支援 GFM 語法即時雙欄預覽、快捷語法工具列，以及複製 HTML、下載 .md 與匯出 PDF。"
    >
      <div className="space-y-4">
        <style>{MARKDOWN_PREVIEW_STYLES}</style>

        {/* Top Action Bar */}
        <div className="wb-card flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">
              Markdown 雙欄編輯
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {markdownLineCount} 行 · {markdownText.length.toLocaleString()} 字元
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
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                <Terminal className="h-3 w-3 text-[#22C55E]" />
                <span>原始碼</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {markdownLineCount} 行 · {markdownText.length} 字元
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
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                <FileText className="h-3 w-3 text-[#22C55E]" />
                <span>即時預覽</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {markdownText.trim() ? "已同步" : "空白"}
              </span>
            </div>

            <div className="min-h-[520px] flex-1 overflow-auto bg-[var(--bg-card)] p-5">
              {markdownText.trim() ? (
                <article
                  className="shark-md-preview"
                  dangerouslySetInnerHTML={{ __html: renderedHtml }}
                />
              ) : (
                <div className="flex h-full min-h-[440px] items-center justify-center text-xs text-[var(--text-muted)]">
                  在左側輸入 Markdown 即可即時渲染預覽
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}

export default MarkdownEditor;
