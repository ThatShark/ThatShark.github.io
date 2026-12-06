export type ViewId =
  | "home"
  | "pdf-organize"
  | "pdf-convert"
  | "pdf-compress"
  | "pdf-compare"
  | "image-editor"
  | "image-convert"
  | "audio-editor"
  | "text-processor"
  | "markdown-editor"
  | "timer"
  | "random-generator"
  | "quick-translate";

export type ToolCategoryId = "pdf" | "image" | "audio" | "text-utils";

export type ToolIconName =
  | "FileStack"
  | "FileOutput"
  | "FileDown"
  | "FileDiff"
  | "SlidersHorizontal"
  | "Eraser"
  | "Image"
  | "AudioWaveform"
  | "FileText"
  | "FileCode2"
  | "Timer"
  | "Dices"
  | "Languages";

export interface ToolDefinition {
  id: Exclude<ViewId, "home">;
  name: string;
  shortDesc: string;
  category: ToolCategoryId;
  keywords: string[];
  iconName: ToolIconName;
}

export interface ToolCategory {
  id: ToolCategoryId;
  label: string;
}

export interface ExternalLinkItem {
  name: string;
  url: string;
}

export const PROFILE_CONFIG = {
  name: "SHARK HUB",
  bio: "專注於實用工具、系統架構與純前端高效率工作流。",
  githubUrl: "https://github.com/ThatShark",
  hackmdUrl: "https://hackmd.io/@ThatShark",
};

export const SIDEBAR_PROJECTS: ExternalLinkItem[] = [
  {
    name: "狼人殺法官輔助",
    url: "https://thatshark.github.io/werewolf-judge/",
  },
];

export const SIDEBAR_NOTES: ExternalLinkItem[] = [
  {
    name: "狼人殺各板子規則",
    url: "https://hackmd.io/@ThatShark/Werewolf/",
  },
];

export const TOOL_CATEGORIES: ToolCategory[] = [
  { id: "pdf", label: "PDF" },
  { id: "image", label: "圖片" },
  { id: "audio", label: "音頻" },
  { id: "text-utils", label: "文字與工具" },
];

export const TOOLS: ToolDefinition[] = [
  {
    id: "pdf-organize",
    name: "PDF 整理與編輯",
    shortDesc: "多檔拖曳合併、頁面縮圖預覽、拖曳排序、旋轉、刪除與添加頁碼匯出。",
    category: "pdf",
    keywords: ["pdf", "merge", "split", "organize", "edit", "rotate", "合併", "拆分", "整理", "頁碼"],
    iconName: "FileStack",
  },
  {
    id: "pdf-convert",
    name: "PDF 轉換中心",
    shortDesc: "圖片與 HTML 轉存 PDF、PDF 轉高解析度圖片批次打包，以及 Office 互轉接口。",
    category: "pdf",
    keywords: ["pdf", "convert", "image", "html", "zip", "office", "轉換", "圖片", "打包"],
    iconName: "FileOutput",
  },
  {
    id: "pdf-compress",
    name: "PDF 壓縮",
    shortDesc: "純前端光柵重編碼 PDF 體積壓縮，支援預設檔位與 JPEG 品質／渲染倍率微調。",
    category: "pdf",
    keywords: ["pdf", "compress", "shrink", "jpeg", "壓縮", "瘦身"],
    iconName: "FileDown",
  },
  {
    id: "pdf-compare",
    name: "PDF 比較",
    shortDesc: "雙 PDF 文件同步翻頁並排檢視，以及像素級差異高亮比對。",
    category: "pdf",
    keywords: ["pdf", "diff", "compare", "overlay", "比較", "差異", "比對"],
    iconName: "FileDiff",
  },
  {
    id: "image-editor",
    name: "圖片編輯器",
    shortDesc: "HTML5 Canvas 品質壓縮、縮放旋轉翻轉、互動式裁剪、文檔掃描增強與本地端 AI 去背。",
    category: "image",
    keywords: ["image", "edit", "crop", "resize", "compress", "rotate", "scan", "ai", "background", "remove", "png", "圖片", "編輯", "裁切", "壓縮", "掃描", "去背", "透明"],
    iconName: "SlidersHorizontal",
  },
  {
    id: "image-convert",
    name: "圖片格式轉換",
    shortDesc: "多檔批次互轉（支援 HEIC / PSD / TIF / SVG / PNG / JPG / WEBP）與 HTML 轉高解析圖片。",
    category: "image",
    keywords: ["image", "convert", "webp", "png", "jpg", "heic", "psd", "tif", "html", "格式", "轉換"],
    iconName: "Image",
  },
  {
    id: "audio-editor",
    name: "音頻剪輯台",
    shortDesc: "波形視覺化檢視、區間剪切、多檔合併、淡入淡出、等功率頭尾銜接與 WAV 匯出。",
    category: "audio",
    keywords: ["audio", "trim", "cut", "waveform", "mp3", "wav", "crossfade", "音頻", "剪輯", "合併"],
    iconName: "AudioWaveform",
  },
  {
    id: "text-processor",
    name: "字數與文本比較",
    shortDesc: "即時中英文字數統計、閱讀時間估算，以及左右雙欄文本差異比較（Diff）。",
    category: "text-utils",
    keywords: ["text", "word", "count", "diff", "compare", "文字", "字數", "計算", "比較", "差異"],
    iconName: "FileText",
  },
  {
    id: "markdown-editor",
    name: "Markdown 編輯器",
    shortDesc: "支援 GFM 即時雙欄預覽、快捷語法工具列，以及複製 HTML、下載 .md 與匯出 PDF。",
    category: "text-utils",
    keywords: ["markdown", "md", "editor", "preview", "pdf", "html", "編輯器", "預覽", "轉檔"],
    iconName: "FileCode2",
  },
  {
    id: "timer",
    name: "計時工具",
    shortDesc: "高精度分圈碼表、可自訂提示音的倒數計時器與多時區即時時鐘。",
    category: "text-utils",
    keywords: ["timer", "stopwatch", "clock", "countdown", "計時", "碼表", "倒數", "時鐘"],
    iconName: "Timer",
  },
  {
    id: "random-generator",
    name: "隨機數字",
    shortDesc: "採用 Web Crypto API 拒絕採樣演算法的加密級無偏差隨機整數產生器與歷史紀錄。",
    category: "text-utils",
    keywords: ["random", "rng", "number", "dice", "crypto", "隨機", "亂數", "抽籤", "數字"],
    iconName: "Dices",
  },
  {
    id: "quick-translate",
    name: "快速翻譯",
    shortDesc: "極簡雙欄技術文件與多語系快速翻譯工作區，保留專有名詞與程式碼區塊格式。",
    category: "text-utils",
    keywords: ["translate", "language", "i18n", "gemini", "翻譯", "語言"],
    iconName: "Languages",
  },
];

export function getToolById(id: string): ToolDefinition | undefined {
  return TOOLS.find((t) => t.id === id);
}

export function getCategoryLabel(categoryId: ToolCategoryId): string {
  return TOOL_CATEGORIES.find((c) => c.id === categoryId)?.label ?? categoryId;
}

export function isValidViewId(value: string | null): value is ViewId {
  if (!value) return false;
  if (value === "home") return true;
  return TOOLS.some((t) => t.id === value);
}
