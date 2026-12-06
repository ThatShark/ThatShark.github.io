"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Home, Search, X } from "lucide-react";
import { TOOLS, type ViewId } from "@/config/workbench";
import { ToolIcon } from "@/components/ToolIcon";

interface CommandPaletteProps {
  open: boolean;
  activeView: ViewId;
  onClose: () => void;
  onSelectView: (view: ViewId) => void;
}

interface PaletteItem {
  id: ViewId;
  code: string;
  name: string;
  description: string;
  category: string;
  status: "READY" | "STANDBY" | "HOME";
  keywords: string[];
  iconName?: (typeof TOOLS)[number]["iconName"];
}

const ALL_ITEMS: PaletteItem[] = [
  {
    id: "home",
    code: "MOD_00",
    name: "個人首頁（Bento Grid）",
    description: "個人簡介、外部連結、精選專案與常用工具快速入口。",
    category: "SYSTEM",
    status: "HOME",
    keywords: ["home", "bento", "profile", "首頁", "個人", "簡介"],
  },
  ...TOOLS.map((t) => ({
    id: t.id as ViewId,
    code: t.code,
    name: t.name,
    description: t.shortDesc,
    category: t.category,
    status: t.status,
    keywords: t.keywords,
    iconName: t.iconName,
  })),
];

export function CommandPalette({
  open,
  activeView,
  onClose,
  onSelectView,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_ITEMS;
    return ALL_ITEMS.filter((item) => {
      return (
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length === 0 ? 0 : (prev + 1) % filtered.length
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length === 0
          ? 0
          : (prev - 1 + filtered.length) % filtered.length
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[selectedIndex];
      if (target) {
        onSelectView(target.id);
        onClose();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-[12vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="指令面板快速切換"
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[var(--border-hover)] bg-[var(--bg-card)]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Header */}
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="輸入工具名稱、分類或關鍵字（例如：文字、diff、pdf、圖片）..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉指令面板"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[52vh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center font-mono text-xs text-[var(--text-muted)]">
              [NO_MATCHING_MODULE // 找不到符合「{query}」的項目]
            </div>
          ) : (
            <ul className="space-y-1">
              {filtered.map((item, idx) => {
                const isSelected = idx === selectedIndex;
                const isCurrent = activeView === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => {
                        onSelectView(item.id);
                        onClose();
                      }}
                      className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "border-[var(--border-hover)] bg-[var(--bg-elevated)]"
                          : "border-transparent hover:bg-[var(--bg-elevated)]/50"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)]">
                          {item.iconName ? (
                            <ToolIcon
                              name={item.iconName}
                              className="h-3.5 w-3.5"
                            />
                          ) : (
                            <Home className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              {item.code}
                            </span>
                            <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                              {item.name}
                            </span>
                            {isCurrent && (
                              <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                            )}
                          </div>
                          <p className="truncate text-xs text-[var(--text-secondary)]">
                            {item.description}
                          </p>
                        </div>
                      </div>

                      <div className="ml-3 flex shrink-0 items-center gap-2">
                        <span className="hidden rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)] sm:inline-block">
                          {item.category}
                        </span>
                        {isSelected && (
                          <CornerDownLeft className="h-3.5 w-3.5 text-[#22C55E]" />
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 font-mono text-[10px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            <span>↑↓ 移動</span>
            <span>ENTER 切換</span>
            <span>ESC 關閉</span>
          </div>
          <span>TOTAL: {filtered.length}</span>
        </div>
      </div>
    </div>
  );
}
