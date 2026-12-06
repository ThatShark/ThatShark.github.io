"use client";

import {
  FileCode2,
  Github,
  Moon,
  Search,
  Sun,
  X,
} from "lucide-react";
import {
  PROFILE_CONFIG,
  TOOL_CATEGORIES,
  TOOLS,
  type ViewId,
} from "@/config/workbench";
import { ToolIcon } from "@/components/ToolIcon";

interface SidebarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  onOpenCommandPalette: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function GeometricAvatar() {
  return (
    <div
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
      aria-hidden="true"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        className="text-[var(--text-primary)]"
      >
        <rect x="4" y="4" width="7" height="7" fill="currentColor" />
        <rect
          x="13"
          y="4"
          width="7"
          height="7"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <rect
          x="4"
          y="13"
          width="7"
          height="7"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <rect x="13" y="13" width="7" height="7" fill="#22C55E" />
      </svg>
    </div>
  );
}

export function Sidebar({
  activeView,
  onSelectView,
  onOpenCommandPalette,
  theme,
  onToggleTheme,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (view: ViewId) => {
    onSelectView(view);
    onCloseMobile();
  };

  const sidebarContent = (
    <aside className="flex h-full w-[250px] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-card)] select-none">
      {/* Top Profile Area */}
      <div className="border-b border-[var(--border-subtle)] p-3">
        <div
          role="button"
          tabIndex={0}
          onClick={() => handleSelect("home")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              handleSelect("home");
            }
          }}
          className={`group relative rounded-lg border p-2.5 transition-colors cursor-pointer ${
            activeView === "home"
              ? "border-[var(--border-hover)] bg-[var(--bg-elevated)]"
              : "border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]/60"
          }`}
          title="返回個人首頁（Bento Grid）"
        >
          <div className="flex items-center gap-2.5">
            <GeometricAvatar />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-mono text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                  {PROFILE_CONFIG.name}
                </span>
                <span className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1 py-0.5 font-mono text-[9px] leading-none text-[var(--text-muted)]">
                  {PROFILE_CONFIG.version}
                </span>
                {activeView === "home" && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#22C55E]"
                    title="目前位於個人首頁"
                  />
                )}
              </div>
              <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                {PROFILE_CONFIG.handle}
              </p>
            </div>
          </div>

          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            {PROFILE_CONFIG.bio}
          </p>

          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
            <span className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
              HOME // BENTO
            </span>
            <div
              className="flex items-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <a
                href={PROFILE_CONFIG.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                title="GitHub"
                className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
              >
                <Github className="h-3.5 w-3.5" />
              </a>
              <a
                href={PROFILE_CONFIG.hackmdUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="HackMD"
                title="HackMD"
                className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
              >
                <FileCode2 className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* Quick Search Trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="mt-2.5 flex w-full items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2 text-left transition-colors hover:border-[var(--border-hover)] cursor-pointer"
        >
          <span className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <span>快速切換</span>
          </span>
          <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            ⌘K / Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Tool List (Expanded, Grouped) */}
      <nav
        aria-label="工具導覽清單"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-4"
      >
        {TOOL_CATEGORIES.map((category) => {
          const categoryTools = TOOLS.filter((t) => t.category === category.id);
          return (
            <div key={category.id}>
              <div className="mb-1.5 px-2 font-mono text-[10px] font-medium tracking-wider text-[var(--text-muted)]">
                {category.label}
              </div>
              <ul className="space-y-0.5">
                {categoryTools.map((tool) => {
                  const isActive = activeView === tool.id;
                  return (
                    <li key={tool.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(tool.id)}
                        className={`group flex w-full items-center justify-between rounded-md border px-2 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
                          isActive
                            ? "border-[var(--border-hover)] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]"
                            : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]/50 hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <ToolIcon
                            name={tool.iconName}
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isActive
                                ? "text-[var(--text-primary)]"
                                : "text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]"
                            }`}
                          />
                          <span className="truncate">{tool.name}</span>
                        </span>
                        <span className="ml-2 flex shrink-0 items-center">
                          {isActive ? (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-[#22C55E]"
                              aria-label="使用中"
                            />
                          ) : tool.status === "READY" ? (
                            <span className="font-mono text-[9px] text-[var(--text-muted)]">
                              RDY
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Bottom Status Bar */}
      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
          <span className="font-mono text-[11px] font-medium tracking-wide text-[var(--text-secondary)]">
            LOCAL_EXECUTION
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "切換至淺色模式" : "切換至深色模式"}
          title={theme === "dark" ? "切換至淺色模式" : "切換至深色模式"}
          className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {theme === "dark" ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <div className="hidden h-screen shrink-0 md:block">{sidebarContent}</div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="工具側邊選單"
        >
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 flex h-full">
            {sidebarContent}
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="關閉選單"
              className="ml-2 mt-3 flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
