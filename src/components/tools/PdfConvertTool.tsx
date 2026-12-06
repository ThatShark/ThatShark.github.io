"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function PdfConvertTool() {
  return (
    <ToolShell
      code="MOD_02"
      category="PDF_TOOLS"
      title="PDF 轉換中心"
      description="PDF 與 PNG / JPG 圖片、純文字、Markdown 之間的快速格式雙向轉換。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="PdfConvertTool"
        plannedFeatures={[
          "PDF 逐頁渲染匯出為高解析度 PNG / JPG（ZIP 打包）",
          "多張圖片批次合併為標準 A4 PDF 文件",
          "純文字與結構化 Markdown 擷取",
        ]}
        engineHint="pdfjs-dist + Canvas API"
      />
    </ToolShell>
  );
}
