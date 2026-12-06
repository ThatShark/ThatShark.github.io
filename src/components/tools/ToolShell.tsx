"use client";

import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";

interface ToolShellProps {
  code: string;
  category: string;
  title: string;
  description: string;
  status?: "READY" | "STANDBY";
  headerRight?: ReactNode;
  children: ReactNode;
}

export function ToolShell({
  code,
  category,
  title,
  description,
  status = "STANDBY",
  headerRight,
  children,
}: ToolShellProps) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      {/* Unified Tool Header */}
      <header className="wb-card rounded-lg p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
              <span>{code}</span>
              <span>/</span>
              <span>{category}</span>
              <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                <ShieldCheck className="h-3 w-3 text-[#22C55E]" />
                <span>CLIENT_ONLY // 本地端處理</span>
              </span>
              {status === "READY" ? (
                <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-primary)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                  ONLINE
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                  STANDBY
                </span>
              )}
            </div>

            <h1 className="mt-2.5 text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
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
      <div className="flex flex-col items-start justify-between gap-6 border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] p-6 rounded-md">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-medium text-[var(--text-primary)]">
            <span className="text-[#22C55E]">&gt;</span>
            <span>[MODULE_STANDBY // 待實作]</span>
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
            <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
              // PLANNED_CAPABILITIES
            </div>
            <ul className="mt-2.5 space-y-1.5">
              {plannedFeatures.map((feat, idx) => (
                <li
                  key={feat}
                  className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"
                >
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    0{idx + 1}
                  </span>
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
              // RUNTIME_SPEC
            </div>
            <div className="mt-2.5 space-y-1.5 font-mono text-xs text-[var(--text-secondary)]">
              <div>EXECUTION: BROWSER_LOCAL</div>
              <div>NETWORK_IO: ZERO_UPLOAD</div>
              <div>TARGET_API: {engineHint}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
