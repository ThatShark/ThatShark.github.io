"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function PdfCompressDiffTool() {
  return (
    <ToolShell
      code="MOD_03"
      category="PDF_TOOLS"
      title="PDF 壓縮與比較"
      description="縮減 PDF 檔案體積，或並排比對兩份文件之間的文字與版面差異。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="PdfCompressDiffTool"
        plannedFeatures={[
          "多段壓縮品質預設（低 / 中 / 高）與檔案大小即時預估",
          "兩份 PDF 文字層級自動差異比對",
          "視覺疊圖（Visual Overlay）標記頁面變動處",
        ]}
        engineHint="pdf-lib + WebAssembly"
      />
    </ToolShell>
  );
}
