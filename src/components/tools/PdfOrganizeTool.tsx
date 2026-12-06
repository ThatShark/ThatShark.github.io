"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function PdfOrganizeTool() {
  return (
    <ToolShell
      code="MOD_01"
      category="PDF_TOOLS"
      title="PDF 整理與編輯"
      description="頁面合併、拆分、拖曳排序、旋轉與單頁刪除，全程於瀏覽器記憶體完成。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="PdfOrganizeTool"
        plannedFeatures={[
          "多份 PDF 合併與自訂頁面範圍拆分",
          "縮圖檢視、拖曳排序與 90° 頁面旋轉",
          "新增頁碼與浮水印並一鍵匯出",
        ]}
        engineHint="pdf-lib + pdfjs-dist"
      />
    </ToolShell>
  );
}
