export type ViewId =
  | "home"
  | "pdf-organize"
  | "pdf-convert"
  | "pdf-compress-diff"
  | "image-editor"
  | "image-bg-remove"
  | "image-convert"
  | "audio-editor"
  | "text-processor"
  | "timer-random"
  | "quick-translate";

export type ToolCategoryId =
  | "PDF_TOOLS"
  | "IMAGE_TOOLS"
  | "AUDIO_TOOLS"
  | "TEXT_&_UTILS";

export interface ToolDefinition {
  id: Exclude<ViewId, "home">;
  code: string;
  name: string;
  shortDesc: string;
  category: ToolCategoryId;
  status: "READY" | "STANDBY";
  keywords: string[];
  iconName:
    | "FileStack"
    | "FileOutput"
    | "FileDiff"
    | "SlidersHorizontal"
    | "Eraser"
    | "Image"
    | "AudioWaveform"
    | "FileText"
    | "Timer"
    | "Languages";
}

export interface ToolCategory {
  id: ToolCategoryId;
  label: string;
}

export const PROFILE_CONFIG = {
  name: "SHARK HUB",
  version: "v1.0",
  handle: "@thatshark",
  role: "PERSONAL_WORKBENCH // LOCAL_TOOLKIT",
  bio: "專注於實用工具、系統架構與純前端高效率工作流。",
  intro:
    "Shark Hub 是一個以零跳轉、低干擾與純前端隱私執行為核心打造的個人數位工作台與本地端工具庫。所有檔案與文本處理皆在瀏覽器本地端完成，不經由任何第三方伺服器。",
  location: "TAIPEI, TW",
  githubUrl: "https://github.com",
  githubHandle: "github.com/thatshark",
  hackmdUrl: "https://hackmd.io",
  hackmdHandle: "hackmd.io/@thatshark",
  stack: ["TypeScript", "Next.js", "WebAssembly", "Tailwind CSS", "Canvas API"],
};

export interface FeaturedProject {
  index: string;
  name: string;
  description: string;
  tags: string[];
  url: string;
  status: string;
}

export const FEATURED_PROJECTS: FeaturedProject[] = [
  {
    index: "01",
    name: "LocalKit Engine",
    description:
      "基於 WebAssembly 與 Web Workers 的瀏覽器端多媒體處理核心，支援零上傳離線轉檔與壓縮。",
    tags: ["TypeScript", "WASM", "Workers"],
    url: "https://github.com",
    status: "ACTIVE",
  },
  {
    index: "02",
    name: "DiffSpec CLI",
    description:
      "輕量級結構化文本與 JSON Schema 差異分析工具，提供精準的語意層級比對報告。",
    tags: ["Node.js", "LCS", "CLI"],
    url: "https://github.com",
    status: "STABLE",
  },
  {
    index: "03",
    name: "Notes2MD Pipeline",
    description:
      "自動化技術筆記整理腳本，將零散草稿轉換為標準化 HackMD 文件格式與目錄索引。",
    tags: ["Markdown", "HackMD", "AST"],
    url: "https://hackmd.io",
    status: "ARCHIVED",
  },
];

export const TOOL_CATEGORIES: ToolCategory[] = [
  { id: "PDF_TOOLS", label: "// PDF_TOOLS" },
  { id: "IMAGE_TOOLS", label: "// IMAGE_TOOLS" },
  { id: "AUDIO_TOOLS", label: "// AUDIO_TOOLS" },
  { id: "TEXT_&_UTILS", label: "// TEXT_&_UTILS" },
];

export const TOOLS: ToolDefinition[] = [
  {
    id: "pdf-organize",
    code: "MOD_01",
    name: "PDF 整理與編輯",
    shortDesc: "多檔拖曳合併、頁面縮圖預覽、拖曳排序、旋轉、刪除與添加頁碼匯出。",
    category: "PDF_TOOLS",
    status: "READY",
    keywords: ["pdf", "merge", "split", "organize", "edit", "rotate", "合併", "拆分", "整理", "頁碼"],
    iconName: "FileStack",
  },
  {
    id: "pdf-convert",
    code: "MOD_02",
    name: "PDF 轉換中心",
    shortDesc: "圖片與 HTML 轉存 PDF、PDF 轉高解析度圖片批次打包，以及 Office 互轉接口。",
    category: "PDF_TOOLS",
    status: "READY",
    keywords: ["pdf", "convert", "image", "html", "zip", "office", "轉換", "圖片", "打包"],
    iconName: "FileOutput",
  },
  {
    id: "pdf-compress-diff",
    code: "MOD_03",
    name: "PDF 壓縮與比較",
    shortDesc: "純前端光柵重編碼 PDF 體積壓縮，以及雙文件同步翻頁與像素差異高亮比對。",
    category: "PDF_TOOLS",
    status: "READY",
    keywords: ["pdf", "compress", "diff", "compare", "overlay", "壓縮", "比較", "差異"],
    iconName: "FileDiff",
  },
  {
    id: "image-editor",
    code: "MOD_04",
    name: "圖片編輯器",
    shortDesc: "HTML5 Canvas 品質壓縮、縮放旋轉翻轉、互動式裁剪與文檔掃描增強。",
    category: "IMAGE_TOOLS",
    status: "READY",
    keywords: ["image", "edit", "crop", "resize", "compress", "rotate", "scan", "圖片", "編輯", "裁切", "壓縮", "掃描"],
    iconName: "SlidersHorizontal",
  },
  {
    id: "image-bg-remove",
    code: "MOD_05",
    name: "AI 去背",
    shortDesc: "本地端 ONNX / WASM 自動移除圖片背景、左右對比檢視、背景預覽與透明 PNG 匯出。",
    category: "IMAGE_TOOLS",
    status: "READY",
    keywords: ["image", "ai", "background", "remove", "png", "去背", "透明"],
    iconName: "Eraser",
  },
  {
    id: "image-convert",
    code: "MOD_06",
    name: "圖片格式轉換",
    shortDesc: "多檔批次互轉（支援 HEIC / PSD / TIF / SVG / PNG / JPG / WEBP）與 HTML 轉高解析圖片。",
    category: "IMAGE_TOOLS",
    status: "READY",
    keywords: ["image", "convert", "webp", "png", "jpg", "heic", "psd", "tif", "html", "格式", "轉換"],
    iconName: "Image",
  },
  {
    id: "audio-editor",
    code: "MOD_07",
    name: "音頻剪輯台",
    shortDesc: "波形視覺化檢視、區間剪切、多檔合併、淡入淡出、等功率頭尾銜接與 WAV 匯出。",
    category: "AUDIO_TOOLS",
    status: "READY",
    keywords: ["audio", "trim", "cut", "waveform", "mp3", "wav", "crossfade", "音頻", "剪輯", "合併"],
    iconName: "AudioWaveform",
  },
  {
    id: "text-processor",
    code: "MOD_08",
    name: "文字處理",
    shortDesc: "即時中英文字數統計、左右雙欄文本差異比較（Diff），以及 Markdown 即時預覽與 PDF 匯出。",
    category: "TEXT_&_UTILS",
    status: "READY",
    keywords: [
      "text",
      "word",
      "count",
      "diff",
      "compare",
      "markdown",
      "md",
      "pdf",
      "文字",
      "字數",
      "計算",
      "比較",
      "編輯器",
    ],
    iconName: "FileText",
  },
  {
    id: "timer-random",
    code: "MOD_09",
    name: "計時與隨機",
    shortDesc: "高精度分圈碼表、附提示音倒數計時、多時區即時時鐘與加密級隨機數字產生器。",
    category: "TEXT_&_UTILS",
    status: "READY",
    keywords: ["timer", "stopwatch", "clock", "countdown", "random", "計時", "碼表", "時鐘", "隨機"],
    iconName: "Timer",
  },
  {
    id: "quick-translate",
    code: "MOD_10",
    name: "快速翻譯",
    shortDesc: "極簡雙欄技術文件與多語系快速翻譯工作區，保留專有名詞與程式碼區塊格式。",
    category: "TEXT_&_UTILS",
    status: "READY",
    keywords: ["translate", "language", "i18n", "gemini", "翻譯", "語言"],
    iconName: "Languages",
  },
];

export const QUICK_ACCESS_TOOL_IDS: Array<Exclude<ViewId, "home">> = [
  "pdf-organize",
  "audio-editor",
  "text-processor",
  "timer-random",
];

export function getToolById(id: string): ToolDefinition | undefined {
  return TOOLS.find((t) => t.id === id);
}

export function isValidViewId(value: string | null): value is ViewId {
  if (!value) return false;
  if (value === "home") return true;
  return TOOLS.some((t) => t.id === value);
}
