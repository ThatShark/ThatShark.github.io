"use client";

import { ArrowRight } from "lucide-react";
import {
  TOOL_CATEGORIES,
  TOOLS,
  type ViewId,
} from "@/config/workbench";
import { ToolIcon } from "@/components/ToolIcon";

interface BentoHomeProps {
  onSelectView: (view: ViewId) => void;
}

export function BentoHome({ onSelectView }: BentoHomeProps) {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          所有工具
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          純前端本地執行，點擊卡片立即使用。
        </p>
      </header>

      <div className="space-y-8">
        {TOOL_CATEGORIES.map((category) => {
          const categoryTools = TOOLS.filter((t) => t.category === category.id);
          return (
            <section key={category.id} className="space-y-3">
              <h2 className="text-sm font-medium text-[var(--text-secondary)]">
                {category.label}
              </h2>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {categoryTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onSelectView(tool.id)}
                    className="wb-card-interactive group flex flex-col justify-between rounded-lg p-5 text-left cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]">
                        <ToolIcon name={tool.iconName} className="h-4 w-4" />
                      </div>
                      <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                    </div>

                    <div className="mt-4">
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {tool.name}
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {tool.shortDesc}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
