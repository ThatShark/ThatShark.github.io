"use client";
/* eslint-disable @next/next/no-img-element */

import {
  ArrowUpRight,
  BookOpen,
  FileCode2,
  FolderGit2,
  Github,
  LayoutGrid,
  PanelLeftClose,
  Search,
  X,
} from "lucide-react";
import {
  PROFILE_CONFIG,
  SIDEBAR_NOTES,
  SIDEBAR_PROJECTS,
  type ViewId,
} from "@/config/workbench";

interface SidebarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  onOpenCommandPalette: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function ProfileAvatar() {
  return (
    <img
      src="/avatar.png"
      alt={PROFILE_CONFIG.name}
      width={40}
      height={40}
      className="h-10 w-10 shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] object-cover"
    />
  );
}

export function Sidebar({
  activeView,
  onSelectView,
  onOpenCommandPalette,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (view: ViewId) => {
    onSelectView(view);
    onCloseMobile();
  };

  const renderSidebarAside = (isDesktop: boolean) => (
    <aside className="flex h-full w-[250px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-card)] select-none">
      {/* Top Profile Area */}
      <div className="border-b border-[var(--border-subtle)] p-4">
        <div className="flex items-start gap-3">
          <ProfileAvatar />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <div className="truncate font-mono text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                {PROFILE_CONFIG.name}
              </div>
              {isDesktop && (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label="收合側邊欄"
                  title="收合側邊欄"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <a
                href={PROFILE_CONFIG.hackmdUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="HackMD"
                title="HackMD (@ThatShark)"
                className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
              >
                <FileCode2 className="h-3.5 w-3.5" />
              </a>
              <a
                href={PROFILE_CONFIG.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                title="GitHub (@ThatShark)"
                className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
              >
                <Github className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
          {PROFILE_CONFIG.bio}
        </p>
      </div>

      {/* Main Navigation & Notes / Projects */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Primary Navigation */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => handleSelect("home")}
            className={`flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
              activeView === "home"
                ? "border-[var(--border-hover)] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
            }`}
          >
            <LayoutGrid className="h-4 w-4 shrink-0" />
            <span>所有工具（首頁）</span>
          </button>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="flex w-full items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-left transition-colors hover:border-[var(--border-hover)] cursor-pointer"
          >
            <span className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>快速搜尋</span>
            </span>
            <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              ⌘K / Ctrl+K
            </kbd>
          </button>
        </div>

        {/* My Notes */}
        <div>
          <div className="mb-2 px-2 text-xs font-medium text-[var(--text-muted)]">
            我的筆記
          </div>
          <ul className="space-y-1">
            {SIDEBAR_NOTES.map((item) => (
              <li key={item.url}>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between rounded-md px-2.5 py-2 text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]" />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <ArrowUpRight className="ml-2 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                </a>
              </li>
            ))}
          </ul>
        </div>

        {/* My Projects */}
        <div>
          <div className="mb-2 px-2 text-xs font-medium text-[var(--text-muted)]">
            我的專案
          </div>
          <ul className="space-y-1">
            {SIDEBAR_PROJECTS.map((item) => (
              <li key={item.url}>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between rounded-md px-2.5 py-2 text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]" />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <ArrowUpRight className="ml-2 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <div
        className={`hidden h-screen shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-in-out md:block ${
          collapsed ? "w-0 opacity-0 pointer-events-none" : "w-[250px] opacity-100"
        }`}
        aria-hidden={collapsed}
      >
        {renderSidebarAside(true)}
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="側邊選單"
        >
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 flex h-full">
            {renderSidebarAside(false)}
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
