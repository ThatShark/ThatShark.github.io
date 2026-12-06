"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

const ToolNavigationContext = createContext<(() => void) | null>(null);

export function ToolNavigationProvider({
  onBack,
  children,
}: {
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <ToolNavigationContext.Provider value={onBack}>
      {children}
    </ToolNavigationContext.Provider>
  );
}

interface ToolShellProps {
  code?: string;
  category: string;
  title: string;
  description: string;
  status?: "READY" | "STANDBY";
  headerRight?: ReactNode;
  children: ReactNode;
}

export function ToolShell({
  category,
  title,
  description,
  headerRight,
  children,
}: ToolShellProps) {
  const onBack = useContext(ToolNavigationContext);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      {onBack && (
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回所有工具</span>
          </button>
        </div>
      )}

      {/* Unified Tool Header */}
      <header className="wb-card rounded-lg p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[var(--text-muted)]">
              {category}
            </div>

            <h1 className="mt-1 text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              {title}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {description}
            </p>
          </div>

          {headerRight && (
            <div className="shrink-0 sm:self-center">{headerRight}</div>
          )}
        </div>
      </header>

      {/* Main Tool Workspace */}
      <div>{children}</div>
    </div>
  );
}

interface ModuleStandbyCardProps {
  moduleId: string;
  plannedFeatures: string[];
  engineHint: string;
}

export function ModuleStandbyCard({
  moduleId,
  plannedFeatures,
  engineHint,
}: ModuleStandbyCardProps) {
  return (
    <div className="wb-card rounded-lg p-6 sm:p-8">
      <div className="flex flex-col items-start justify-between gap-6 rounded-md border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] p-6">
        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--text-primary)]">
            功能建置中
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            此模組外框與獨立元件結構已就緒，可直接在{" "}
            <code className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-primary)]">
              src/components/tools/{moduleId}.tsx
            </code>{" "}
            中接續開發核心功能。
          </p>
        </div>

        <div className="grid w-full grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-5 md:grid-cols-2">
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)]">
              規劃功能
            </div>
            <ul className="mt-2.5 space-y-1.5">
              {plannedFeatures.map((feat) => (
                <li
                  key={feat}
                  className="text-xs text-[var(--text-secondary)]"
                >
                  • {feat}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)]">
              執行規格
            </div>
            <div className="mt-2.5 space-y-1.5 font-mono text-xs text-[var(--text-secondary)]">
              <div>瀏覽器本地端執行</div>
              <div>零上傳隱私保護</div>
              <div>目標 API：{engineHint}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
