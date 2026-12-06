"use client";

import {
  ArrowRight,
  ArrowUpRight,
  Command,
  FileCode2,
  Github,
  Terminal,
} from "lucide-react";
import {
  FEATURED_PROJECTS,
  PROFILE_CONFIG,
  QUICK_ACCESS_TOOL_IDS,
  TOOLS,
  type ViewId,
} from "@/config/workbench";
import { ToolIcon } from "@/components/ToolIcon";

interface BentoHomeProps {
  onSelectView: (view: ViewId) => void;
  onOpenCommandPalette: () => void;
}

export function BentoHome({
  onSelectView,
  onOpenCommandPalette,
}: BentoHomeProps) {
  const quickTools = QUICK_ACCESS_TOOL_IDS.map((id) =>
    TOOLS.find((t) => t.id === id)
  ).filter((t): t is NonNullable<typeof t> => Boolean(t));

  const readyCount = TOOLS.filter((t) => t.status === "READY").length;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      {/* Top Monospace Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-muted)]">
          <Terminal className="h-3.5 w-3.5 text-[#22C55E]" />
          <span>~/SHARK_HUB/HOME</span>
          <span className="text-[var(--border-hover)]">/</span>
          <span className="text-[var(--text-secondary)]">BENTO_OVERVIEW</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-muted)]">
          <span>MODULES: {TOOLS.length}</span>
          <span>ACTIVE: {readyCount}</span>
          <span className="hidden sm:inline">{PROFILE_CONFIG.location}</span>
        </div>
      </div>

      {/* Bento Grid Row 1: Intro (8 cols) + External Links (4 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Large Personal Intro Card */}
        <section className="wb-card flex flex-col justify-between rounded-lg p-6 lg:col-span-8">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                {PROFILE_CONFIG.role}
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                00 // IDENTITY
              </span>
            </div>

            <h1 className="mt-5 flex flex-wrap items-center gap-2 font-mono text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
              <span>{PROFILE_CONFIG.name}</span>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--text-secondary)]">
                {PROFILE_CONFIG.version}
              </span>
              <span
                aria-hidden="true"
                className="animate-terminal-cursor inline-block h-6 w-2.5 bg-[#22C55E]"
              />
            </h1>

            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
              {PROFILE_CONFIG.intro}
            </p>
          </div>

          <div className="mt-6 space-y-4">
            {/* Tech Stack Tags */}
            <div className="flex flex-wrap gap-1.5">
              {PROFILE_CONFIG.stack.map((tech) => (
                <span
                  key={tech}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                >
                  {tech}
                </span>
              ))}
            </div>

            {/* Action Bar */}
            <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] pt-4">
              <button
                type="button"
                onClick={() => onSelectView("text-processor")}
                className="inline-flex items-center gap-2 rounded-md bg-[#22C55E] px-3.5 py-2 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] cursor-pointer"
              >
                <span>開啟文字處理工具</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Command className="h-3.5 w-3.5" />
                <span>Cmd/Ctrl + K 切換模組</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Stack: GitHub & HackMD Link Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-4 lg:grid-cols-1">
          <a
            href={PROFILE_CONFIG.githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="wb-card-interactive group flex flex-col justify-between rounded-lg p-5"
          >
            <div className="flex items-start justify-between">
              <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                <Github className="h-4 w-4" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
            </div>

            <div className="mt-5">
              <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                01 // REPOSITORY
              </div>
              <div className="mt-1 text-base font-semibold text-[var(--text-primary)]">
                GitHub
              </div>
              <div className="mt-0.5 font-mono text-xs text-[var(--text-secondary)]">
                {PROFILE_CONFIG.githubHandle}
              </div>
            </div>
          </a>

          <a
            href={PROFILE_CONFIG.hackmdUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="wb-card-interactive group flex flex-col justify-between rounded-lg p-5"
          >
            <div className="flex items-start justify-between">
              <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                <FileCode2 className="h-4 w-4" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
            </div>

            <div className="mt-5">
              <div className="font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                02 // KNOWLEDGE_BASE
              </div>
              <div className="mt-1 text-base font-semibold text-[var(--text-primary)]">
                HackMD
              </div>
              <div className="mt-0.5 font-mono text-xs text-[var(--text-secondary)]">
                {PROFILE_CONFIG.hackmdHandle}
              </div>
            </div>
          </a>
        </div>
      </div>

      {/* Bento Grid Row 2: Featured Projects */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-xs font-medium tracking-wider text-[var(--text-secondary)]">
            // FEATURED_PROJECTS
          </h2>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            03 ITEMS
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {FEATURED_PROJECTS.map((project) => (
            <a
              key={project.index}
              href={project.url}
              target="_blank"
              rel="noopener noreferrer"
              className="wb-card-interactive group flex flex-col justify-between rounded-lg p-5"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    PRJ_{project.index}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                      {project.status}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                  </div>
                </div>

                <h3 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
                  {project.name}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {project.description}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                {project.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </a>
          ))}
        </div>
      </section>

      {/* Bento Grid Row 3: Quick Access Tools */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-xs font-medium tracking-wider text-[var(--text-secondary)]">
            // QUICK_ACCESS_TOOLS
          </h2>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            1-CLICK_SWITCH
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {quickTools.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectView(tool.id)}
              className="wb-card-interactive group flex flex-col justify-between rounded-lg p-4 text-left cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                  <ToolIcon name={tool.iconName} className="h-4 w-4" />
                </div>
                <span className="flex items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                  {tool.status === "READY" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                  )}
                  {tool.code}
                </span>
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    {tool.name}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                  {tool.shortDesc}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
