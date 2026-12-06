"use client";

import { useCallback, useEffect, useState } from "react";
import { Menu, PanelLeftOpen, Search } from "lucide-react";
import {
  getToolById,
  isValidViewId,
  PROFILE_CONFIG,
  type ViewId,
} from "@/config/workbench";
import { Sidebar } from "@/components/Sidebar";
import { CommandPalette } from "@/components/CommandPalette";
import { BentoHome } from "@/components/BentoHome";
import { ToolNavigationProvider } from "@/components/tools/ToolShell";
import { PdfOrganizer } from "@/components/tools/PdfOrganizer";
import { PdfConverter } from "@/components/tools/PdfConverter";
import { PdfCompress } from "@/components/tools/PdfCompress";
import { PdfCompare } from "@/components/tools/PdfCompare";
import { ImageEditor } from "@/components/tools/ImageEditor";
import { ImageConverter } from "@/components/tools/ImageConverter";
import { AudioEditor } from "@/components/tools/AudioEditor";
import { TextProcessorTool } from "@/components/tools/TextProcessorTool";
import { MarkdownEditor } from "@/components/tools/MarkdownEditor";
import { TimerUtils } from "@/components/tools/TimerUtils";
import { RandomGenerator } from "@/components/tools/RandomGenerator";
import { Translator } from "@/components/tools/Translator";

const STORAGE_KEY_VIEW = "wb_last_view";
const STORAGE_KEY_SIDEBAR = "wb_sidebar_collapsed";

export function WorkbenchApp() {
  const [activeView, setActiveView] = useState<ViewId>("home");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  // Restore last active view & sidebar state from localStorage on mount
  useEffect(() => {
    try {
      const savedView = localStorage.getItem(STORAGE_KEY_VIEW);
      if (isValidViewId(savedView)) {
        setActiveView(savedView);
      }

      const savedSidebar = localStorage.getItem(STORAGE_KEY_SIDEBAR);
      if (savedSidebar === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage access errors
    } finally {
      setHydrated(true);
    }
  }, []);

  // Persist active view
  const handleSelectView = useCallback((view: ViewId) => {
    setActiveView(view);
    try {
      localStorage.setItem(STORAGE_KEY_VIEW, view);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Toggle desktop sidebar collapse
  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY_SIDEBAR, next ? "1" : "0");
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  }, []);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const currentTool = activeView === "home" ? null : getToolById(activeView);

  const renderMainView = () => {
    switch (activeView) {
      case "home":
        return <BentoHome onSelectView={handleSelectView} />;
      case "pdf-organize":
        return <PdfOrganizer />;
      case "pdf-convert":
        return <PdfConverter />;
      case "pdf-compress":
        return <PdfCompress />;
      case "pdf-compare":
        return <PdfCompare />;
      case "image-editor":
        return <ImageEditor />;
      case "image-convert":
        return <ImageConverter />;
      case "audio-editor":
        return <AudioEditor />;
      case "text-processor":
        return <TextProcessorTool />;
      case "markdown-editor":
        return <MarkdownEditor />;
      case "timer":
        return <TimerUtils />;
      case "random-generator":
        return <RandomGenerator />;
      case "quick-translate":
        return <Translator />;
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-dot-grid text-[var(--text-primary)]">
      <Sidebar
        activeView={activeView}
        onSelectView={handleSelectView}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      {/* Right Main Pane */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Desktop Expand Sidebar Button (shown when collapsed) */}
        {sidebarCollapsed && (
          <button
            type="button"
            onClick={handleToggleSidebar}
            aria-label="展開側邊欄"
            title="展開側邊欄"
            className="hidden md:inline-flex items-center gap-1.5 fixed top-4 left-4 z-30 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]/90 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-sm transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <PanelLeftOpen className="h-3.5 w-3.5" />
            <span className="font-mono text-[11px]">側邊欄</span>
          </button>
        )}

        {/* Mobile Top Bar */}
        <header className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2.5 md:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="開啟側邊選單"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {currentTool ? currentTool.name : PROFILE_CONFIG.name}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="開啟快速搜尋面板"
            className="flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]"
          >
            <Search className="h-3.5 w-3.5" />
            <span>⌘K</span>
          </button>
        </header>

        {/* Scrollable Content Canvas */}
        <main
          className={`flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 transition-opacity duration-150 ${
            sidebarCollapsed ? "md:pt-14" : ""
          } ${hydrated ? "opacity-100" : "opacity-0"}`}
        >
          <ToolNavigationProvider onBack={() => handleSelectView("home")}>
            {renderMainView()}
          </ToolNavigationProvider>
        </main>
      </div>

      {/* Global Command Palette */}
      <CommandPalette
        open={paletteOpen}
        activeView={activeView}
        onClose={() => setPaletteOpen(false)}
        onSelectView={handleSelectView}
      />
    </div>
  );
}
