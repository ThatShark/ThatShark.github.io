"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  KeyRound,
  Languages,
  Loader2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";

interface LanguageOption {
  code: string;
  label: string;
  shortCode: string;
}

const QUICK_LANGUAGES: LanguageOption[] = [
  { code: "zh-TW", label: "繁體中文", shortCode: "zh-TW" },
  { code: "en", label: "英文", shortCode: "en" },
  { code: "ja", label: "日文", shortCode: "ja" },
  { code: "ko", label: "韓文", shortCode: "ko" },
];

const EXTRA_LANGUAGES: LanguageOption[] = [
  { code: "zh-CN", label: "簡體中文", shortCode: "zh-CN" },
  { code: "fr", label: "法文", shortCode: "fr" },
  { code: "de", label: "德文", shortCode: "de" },
  { code: "es", label: "西班牙文", shortCode: "es" },
];

const ALL_TARGET_LANGUAGES: LanguageOption[] = [
  ...QUICK_LANGUAGES,
  ...EXTRA_LANGUAGES,
];

const LANGUAGE_LABELS: Record<string, string> = {
  auto: "Auto-detect",
  "zh-TW": "Traditional Chinese (繁體中文，台灣用語)",
  "zh-CN": "Simplified Chinese (简体中文)",
  en: "English",
  ja: "Japanese (日本語)",
  ko: "Korean (한국어)",
  fr: "French (Français)",
  de: "German (Deutsch)",
  es: "Spanish (Español)",
};

const API_KEY_STORAGE_KEY = "shark_hub:gemini_api_key";
const MODEL_STORAGE_KEY = "shark_hub:gemini_model";
const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const MAX_TEXT_LENGTH = 30000;

const SAMPLE_TECH_TEXT = `## Rate Limiter Middleware

Use \`createRateLimiter()\` to protect API endpoints from burst traffic while preserving low latency for authenticated clients.

\`\`\`ts
export const limiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: "shark_hub:api",
});
\`\`\`

- Returns HTTP \`429 Too Many Requests\` when the quota is exceeded.
- Includes \`Retry-After\` and \`X-RateLimit-Remaining\` headers in every response.`;

interface GeminiPart {
  text?: string;
}

interface GeminiCandidate {
  content?: {
    parts?: GeminiPart[];
  };
  finishReason?: string;
}

interface GeminiGenerateResponse {
  candidates?: GeminiCandidate[];
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

interface TranslateErrorState {
  code: string;
  message: string;
}

function countLines(text: string): number {
  if (text.length === 0) return 0;
  return text.split(/\r\n|\r|\n/).length;
}

function getLangDisplay(code: string): string {
  if (code === "auto") return "AUTO";
  const found = ALL_TARGET_LANGUAGES.find((l) => l.code === code);
  return found ? `${found.label} (${found.shortCode})` : code;
}

function resolveLanguageLabel(code: string): string {
  return LANGUAGE_LABELS[code] ?? code;
}

function maskApiKey(key: string): string {
  if (key.length <= 8) return "••••••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function Translator() {
  const [sourceLang, setSourceLang] = useState<string>("auto");
  const [targetLang, setTargetLang] = useState<string>("zh-TW");
  const [sourceText, setSourceText] = useState<string>("");
  const [translatedText, setTranslatedText] = useState<string>("");
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [savedApiKey, setSavedApiKey] = useState<string>("");
  const [apiKeyInput, setApiKeyInput] = useState<string>("");
  const [savedModel, setSavedModel] = useState<string>(DEFAULT_GEMINI_MODEL);
  const [modelInput, setModelInput] = useState<string>(DEFAULT_GEMINI_MODEL);
  const [isKeyPanelOpen, setIsKeyPanelOpen] = useState<boolean>(false);
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [keySavedToast, setKeySavedToast] = useState<boolean>(false);
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [errorState, setErrorState] = useState<TranslateErrorState | null>(
    null
  );

  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(API_KEY_STORAGE_KEY)?.trim() ?? "";
      if (stored.length > 0) {
        setSavedApiKey(stored);
        setApiKeyInput(stored);
      }
      const storedModel =
        window.localStorage.getItem(MODEL_STORAGE_KEY)?.trim() ?? "";
      if (storedModel.length > 0) {
        setSavedModel(storedModel);
        setModelInput(storedModel);
      }
    } catch {
      // Ignore localStorage access errors in restricted browsing contexts
    } finally {
      setHydrated(true);
    }

    return () => {
      abortControllerRef.current?.abort();
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const hasApiKey = savedApiKey.length > 0;

  const sourceStats = useMemo(
    () => ({
      chars: sourceText.length,
      lines: countLines(sourceText),
    }),
    [sourceText]
  );

  const targetStats = useMemo(
    () => ({
      chars: translatedText.length,
      lines: countLines(translatedText),
    }),
    [translatedText]
  );

  const handleSaveApiKey = useCallback(() => {
    const trimmed = apiKeyInput.trim();
    if (trimmed.length === 0) {
      setErrorState({
        code: "INVALID_API_KEY",
        message: "請輸入有效的 Gemini API Key 後再儲存。",
      });
      return;
    }

    try {
      const normalizedModel = modelInput.trim() || DEFAULT_GEMINI_MODEL;
      window.localStorage.setItem(API_KEY_STORAGE_KEY, trimmed);
      window.localStorage.setItem(MODEL_STORAGE_KEY, normalizedModel);
      setSavedApiKey(trimmed);
      setApiKeyInput(trimmed);
      setSavedModel(normalizedModel);
      setModelInput(normalizedModel);
      setErrorState(null);
      setKeySavedToast(true);
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        setKeySavedToast(false);
        setIsKeyPanelOpen(false);
      }, 900);
    } catch {
      setErrorState({
        code: "STORAGE_ERROR",
        message: "無法寫入瀏覽器 localStorage，請檢查瀏覽器隱私設定。",
      });
    }
  }, [apiKeyInput, modelInput]);

  const handleModelChange = useCallback((value: string) => {
    setModelInput(value);
    const normalized = value.trim() || DEFAULT_GEMINI_MODEL;
    setSavedModel(normalized);
    try {
      window.localStorage.setItem(MODEL_STORAGE_KEY, normalized);
    } catch {
      // Ignore localStorage access errors in restricted browsing contexts
    }
  }, []);

  const handleClearApiKey = useCallback(() => {
    try {
      window.localStorage.removeItem(API_KEY_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
    setSavedApiKey("");
    setApiKeyInput("");
    setShowApiKey(false);
    setKeySavedToast(false);
  }, []);

  const handleTranslate = useCallback(async () => {
    if (sourceText.trim().length === 0 || isTranslating) {
      return;
    }

    const activeKey = savedApiKey.trim();
    if (activeKey.length === 0) {
      setIsKeyPanelOpen(true);
      setErrorState({
        code: "API_KEY_NOT_CONFIGURED",
        message:
          "尚未設定 Gemini API Key，請先於上方 API_KEY 設定欄輸入並儲存您的金鑰。",
      });
      return;
    }

    if (sourceText.length > MAX_TEXT_LENGTH) {
      setErrorState({
        code: "TEXT_TOO_LONG",
        message: `單次翻譯上限為 ${MAX_TEXT_LENGTH.toLocaleString()} 字元，請分段處理。`,
      });
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsTranslating(true);
    setErrorState(null);
    const startTime = performance.now();

    const sourceLabel = resolveLanguageLabel(sourceLang);
    const targetLabel = resolveLanguageLabel(targetLang);

    const systemPrompt = [
      "You are a precision technical and multilingual translator.",
      sourceLang === "auto"
        ? `Automatically detect the source language and translate the input faithfully into ${targetLabel}.`
        : `Translate the input faithfully from ${sourceLabel} into ${targetLabel}.`,
      "Strict rules:",
      "1. Preserve all fenced code blocks (```...```), inline code (`...`), variable/function/class identifiers, CLI commands, URLs, and file paths verbatim.",
      "2. Keep established software engineering and domain technical terminology accurate and natural in the target language.",
      "3. Preserve original Markdown structure, headings, bullet lists, tables, indentation, and line breaks.",
      "4. Output ONLY the translated text. Do not add explanations, notes, greetings, or surrounding quotes.",
    ].join("\n");

    const activeModel = savedModel.trim() || DEFAULT_GEMINI_MODEL;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      activeModel
    )}:generateContent?key=${encodeURIComponent(activeKey)}`;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: sourceText }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
          },
        }),
        signal: controller.signal,
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as GeminiGenerateResponse;

      if (!response.ok) {
        const errCode = data.error?.status || `HTTP_${response.status}`;
        const rawMessage = data.error?.message || "Gemini API 回傳錯誤。";
        const safeMessage = rawMessage.split(activeKey).join("[REDACTED]");

        if (response.status === 401 || response.status === 403) {
          setIsKeyPanelOpen(true);
          setErrorState({
            code: errCode,
            message: `API Key 驗證失敗或無權限，請確認您的 Gemini API Key 是否正確：${safeMessage}`,
          });
          return;
        }

        if (response.status === 429) {
          setErrorState({
            code: errCode,
            message: "Gemini API 請求過於頻繁或額度已達上限，請稍後再試。",
          });
          return;
        }

        setErrorState({
          code: errCode,
          message: `翻譯服務呼叫失敗：${safeMessage}`,
        });
        return;
      }

      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const result = parts
        .map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("")
        .replace(/\n$/, "");

      if (result.trim().length === 0) {
        const finishReason = data.candidates?.[0]?.finishReason;
        setErrorState({
          code: "EMPTY_TRANSLATION",
          message: finishReason
            ? `模型未回傳翻譯內容（狀態：${finishReason}）。`
            : "模型未回傳有效翻譯內容，請稍後再試。",
        });
        return;
      }

      setTranslatedText(result);
      setLastDurationMs(Math.round(performance.now() - startTime));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      const detail =
        err instanceof Error ? err.message : "無法連線至 Gemini API 伺服器。";
      setErrorState({
        code: "NETWORK_ERROR",
        message: `網路連線異常：${detail}`,
      });
    } finally {
      setIsTranslating(false);
    }
  }, [sourceText, sourceLang, targetLang, isTranslating, savedApiKey, savedModel]);

  const handleSwapLanguages = useCallback(() => {
    const prevSource = sourceLang;
    const prevTarget = targetLang;

    if (prevSource === "auto") {
      setSourceLang(prevTarget);
      setTargetLang(prevTarget === "zh-TW" ? "en" : "zh-TW");
    } else {
      setSourceLang(prevTarget);
      setTargetLang(prevSource);
    }

    if (translatedText.trim().length > 0) {
      const nextSourceText = translatedText;
      const nextTranslatedText = sourceText;
      setSourceText(nextSourceText);
      setTranslatedText(nextTranslatedText);
      setErrorState(null);
    }
  }, [sourceLang, targetLang, sourceText, translatedText]);

  const handleCopy = useCallback(async () => {
    if (translatedText.length === 0) return;
    try {
      await navigator.clipboard.writeText(translatedText);
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 1800);
    } catch {
      setErrorState({
        code: "CLIPBOARD_ERROR",
        message: "無法存取剪貼簿，請手動選取並複製譯文。",
      });
    }
  }, [translatedText]);

  const handleClear = useCallback(() => {
    abortControllerRef.current?.abort();
    setSourceText("");
    setTranslatedText("");
    setErrorState(null);
    setLastDurationMs(null);
    setIsTranslating(false);
  }, []);

  const handleLoadSample = useCallback(() => {
    setSourceLang("auto");
    setTargetLang("zh-TW");
    setSourceText(SAMPLE_TECH_TEXT);
    setErrorState(null);
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        void handleTranslate();
      }
    },
    [handleTranslate]
  );

  const isSourceExtra = EXTRA_LANGUAGES.some((l) => l.code === sourceLang);
  const isTargetExtra = EXTRA_LANGUAGES.some((l) => l.code === targetLang);

  return (
    <ToolShell
      category="文字與工具"
      title="快速翻譯"
      description="極簡雙欄技術文件與多語系快速翻譯工作區，保留專有名詞與程式碼區塊格式（BYOK 純前端模式）。"
      headerRight={
        <div className="flex items-center gap-2 font-mono text-[11px]">
          {!hydrated ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-muted)]">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>[LOADING_KEY]</span>
            </span>
          ) : hasApiKey ? (
            <button
              type="button"
              onClick={() => setIsKeyPanelOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
              <span>API 金鑰已就緒</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsKeyPanelOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-amber-400 transition-colors hover:border-amber-400/70"
            >
              <AlertTriangle className="h-3 w-3" />
              <span>[API_KEY_REQUIRED]</span>
            </button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Collapsible BYOK API_KEY Settings Bar */}
        <div className="wb-card overflow-hidden rounded-lg">
          <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5 font-mono text-xs">
              {!hydrated ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  [INITIALIZING_LOCAL_KEY...]
                </span>
              ) : hasApiKey ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#22C55E]/30 bg-[#22C55E]/10 px-2 py-0.5 text-[11px] font-medium text-[#22C55E]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                    Gemini API (BYOK)
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    KEY: {maskApiKey(savedApiKey)}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    MODEL: {savedModel}
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                    <AlertTriangle className="h-3 w-3" />
                    [API_KEY_NOT_SET]
                  </span>
                  <span className="font-sans text-xs text-[var(--text-secondary)]">
                    請點擊右側設定您自己的 Gemini API Key（僅存於本機瀏覽器）。
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--text-muted)]">
              <span className="hidden sm:inline">CODE_SAFE: ON</span>
              {lastDurationMs !== null && <span>LATENCY: {lastDurationMs}ms</span>}
              <button
                type="button"
                onClick={() => setIsKeyPanelOpen((prev) => !prev)}
                aria-expanded={isKeyPanelOpen}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)]"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#22C55E]" />
                <span>API_KEY 設定</span>
                {isKeyPanelOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                )}
              </button>
            </div>
          </div>

          {isKeyPanelOpen && (
            <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-3.5">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <input
                      type={showApiKey ? "text" : "password"}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSaveApiKey();
                        }
                      }}
                      placeholder="輸入您的 Gemini API Key (AIza...)"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] py-1.5 pl-3 pr-9 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-hover)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((prev) => !prev)}
                      title={showApiKey ? "隱藏金鑰" : "顯示金鑰"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      {showApiKey ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveApiKey}
                      disabled={apiKeyInput.trim().length === 0}
                      className="inline-flex items-center gap-1.5 rounded bg-[#22C55E] px-3.5 py-1.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {keySavedToast ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>已儲存</span>
                        </>
                      ) : (
                        <span>儲存金鑰</span>
                      )}
                    </button>

                    {hasApiKey && (
                      <button
                        type="button"
                        onClick={handleClearApiKey}
                        className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-red-500/40 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>清除</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label
                    htmlFor="gemini-model-input"
                    className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)] sm:w-14"
                  >
                    Model
                  </label>
                  <input
                    id="gemini-model-input"
                    type="text"
                    value={modelInput}
                    onChange={(e) => handleModelChange(e.target.value)}
                    onBlur={() => {
                      if (modelInput.trim().length === 0) {
                        handleModelChange(DEFAULT_GEMINI_MODEL);
                      }
                    }}
                    placeholder={DEFAULT_GEMINI_MODEL}
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-hover)] focus:outline-none sm:max-w-xs"
                  />
                  {modelInput.trim() !== DEFAULT_GEMINI_MODEL && (
                    <button
                      type="button"
                      onClick={() => handleModelChange(DEFAULT_GEMINI_MODEL)}
                      className="self-start rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] sm:self-auto"
                    >
                      重設預設
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <div className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
                    <span>
                      BYOK 模式：金鑰僅儲存於此瀏覽器的{" "}
                      <code className="font-mono text-[var(--text-secondary)]">
                        localStorage
                      </code>
                      ，翻譯請求直接由瀏覽器發送至 Google Gemini REST API。
                    </span>
                  </div>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[#22C55E] underline-offset-2 hover:underline"
                  >
                    取得 Gemini API Key ↗
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Language Control Bar */}
        <div className="wb-card rounded-lg p-3.5">
          <div className="grid grid-cols-1 items-center gap-3 lg:grid-cols-[1fr_auto_1fr]">
            {/* Source Language Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                SRC
              </span>
              <button
                type="button"
                onClick={() => setSourceLang("auto")}
                className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  sourceLang === "auto"
                    ? "border-[#22C55E] bg-[#22C55E] text-[#052E16]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                自動偵測{" "}
                <span className="font-mono text-[10px] opacity-80">AUTO</span>
              </button>
              {QUICK_LANGUAGES.map((lang) => {
                const active = sourceLang === lang.code;
                return (
                  <button
                    key={`src-${lang.code}`}
                    type="button"
                    onClick={() => setSourceLang(lang.code)}
                    className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-[#22C55E] bg-[#22C55E] text-[#052E16]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
              <select
                aria-label="更多來源語言"
                value={isSourceExtra ? sourceLang : ""}
                onChange={(e) => {
                  if (e.target.value) setSourceLang(e.target.value);
                }}
                className={`rounded border px-2 py-1 text-xs outline-none transition-colors ${
                  isSourceExtra
                    ? "border-[#22C55E] bg-[#22C55E] font-medium text-[#052E16]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                }`}
              >
                <option value="" disabled>
                  其他語言...
                </option>
                {EXTRA_LANGUAGES.map((lang) => (
                  <option
                    key={`src-extra-${lang.code}`}
                    value={lang.code}
                    className="bg-[var(--bg-card)] text-[var(--text-primary)]"
                  >
                    {lang.label} ({lang.shortCode})
                  </option>
                ))}
              </select>
            </div>

            {/* Swap Button */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={handleSwapLanguages}
                title="對調來源與目標語言"
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span className="lg:hidden">對調語言</span>
              </button>
            </div>

            {/* Target Language Pills */}
            <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
              <span className="mr-1 font-mono text-[10px] tracking-wider text-[var(--text-muted)]">
                TGT
              </span>
              {QUICK_LANGUAGES.map((lang) => {
                const active = targetLang === lang.code;
                return (
                  <button
                    key={`tgt-${lang.code}`}
                    type="button"
                    onClick={() => setTargetLang(lang.code)}
                    className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-[#22C55E] bg-[#22C55E] text-[#052E16]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
              <select
                aria-label="更多目標語言"
                value={isTargetExtra ? targetLang : ""}
                onChange={(e) => {
                  if (e.target.value) setTargetLang(e.target.value);
                }}
                className={`rounded border px-2 py-1 text-xs outline-none transition-colors ${
                  isTargetExtra
                    ? "border-[#22C55E] bg-[#22C55E] font-medium text-[#052E16]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                }`}
              >
                <option value="" disabled>
                  其他語言...
                </option>
                {EXTRA_LANGUAGES.map((lang) => (
                  <option
                    key={`tgt-extra-${lang.code}`}
                    value={lang.code}
                    className="bg-[var(--bg-card)] text-[var(--text-primary)]"
                  >
                    {lang.label} ({lang.shortCode})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Two-Column Workspace */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Source Pane */}
          <section className="wb-card flex flex-col overflow-hidden rounded-lg">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
                <Languages className="h-3.5 w-3.5 text-[#22C55E]" />
                <span>來源語言 · {getLangDisplay(sourceLang)}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>範例</span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={sourceText.length === 0 && translatedText.length === 0}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>清除</span>
                </button>
              </div>
            </div>

            <div className="flex-1 p-4">
              <textarea
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="輸入或貼上需要翻譯的技術文件、Markdown 或多語系文字...&#10;&#10;按 Ctrl+Enter (macOS: Cmd+Enter) 快速開始翻譯。"
                spellCheck={false}
                className="h-80 w-full resize-none rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 font-sans text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-hover)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
              <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-muted)]">
                <span>CHARS: {sourceStats.chars.toLocaleString()}</span>
                <span>LINES: {sourceStats.lines.toLocaleString()}</span>
                <span className="hidden sm:inline">SHORTCUT: Ctrl+Enter</span>
              </div>

              <button
                type="button"
                onClick={() => void handleTranslate()}
                disabled={isTranslating || sourceText.trim().length === 0}
                className="inline-flex items-center gap-2 rounded bg-[#22C55E] px-4 py-1.5 text-xs font-semibold text-[#052E16] transition-colors hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isTranslating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="font-mono">TRANSLATING...</span>
                  </>
                ) : (
                  <>
                    <Languages className="h-3.5 w-3.5" />
                    <span>開始翻譯</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Target Pane */}
          <section className="wb-card flex flex-col overflow-hidden rounded-lg">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isTranslating
                      ? "bg-amber-400"
                      : errorState
                        ? "bg-red-500"
                        : translatedText
                          ? "bg-[#22C55E]"
                          : "bg-[var(--text-muted)]"
                  }`}
                />
                <span>目標語言 · {getLangDisplay(targetLang)}</span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={translatedText.length === 0}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                    <span className="text-[#22C55E]">已複製</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>複製譯文</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-3 p-4">
              {errorState && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-md border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <div className="min-w-0 space-y-1">
                    <div className="font-mono text-[11px] font-semibold text-red-400">
                      [{errorState.code}]
                    </div>
                    <p className="leading-relaxed text-[var(--text-primary)]">
                      {errorState.message}
                    </p>
                  </div>
                </div>
              )}

              <div className="relative flex-1">
                {isTranslating ? (
                  <div className="flex h-80 flex-col items-center justify-center gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-4">
                    <Loader2 className="h-5 w-5 animate-spin text-[#22C55E]" />
                    <div className="font-mono text-xs text-[var(--text-secondary)]">
                      TRANSLATING...
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)]">
                      {sourceLang.toUpperCase()} -&gt; {targetLang.toUpperCase()}
                    </div>
                  </div>
                ) : translatedText.length > 0 ? (
                  <div className="h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 font-sans text-sm leading-relaxed text-[var(--text-primary)]">
                    {translatedText}
                  </div>
                ) : (
                  <div className="flex h-80 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] p-6 text-center">
                    <div className="font-mono text-xs text-[var(--text-muted)]">
                      尚未產生翻譯結果
                    </div>
                    <p className="max-w-xs text-xs text-[var(--text-muted)]">
                      譯文將顯示於此處，並保留原始 Markdown、程式碼區塊與技術專有名詞。
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 font-mono text-[11px] text-[var(--text-muted)]">
              <div className="flex items-center gap-3">
                <span>CHARS: {targetStats.chars.toLocaleString()}</span>
                <span>LINES: {targetStats.lines.toLocaleString()}</span>
              </div>
              <span>
                STATUS:{" "}
                {isTranslating
                  ? "TRANSLATING"
                  : errorState
                    ? "ERROR"
                    : translatedText
                      ? "DONE"
                      : "IDLE"}
              </span>
            </div>
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
