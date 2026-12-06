"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function ImageConvertTool() {
  return (
    <ToolShell
      code="MOD_06"
      category="IMAGE_TOOLS"
      title="圖片格式轉換"
      description="PNG、JPG、WebP、AVIF 批次格式轉換與壓縮品質控制。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="ImageConvertTool"
        plannedFeatures={[
          "拖曳多張圖片批次轉檔（WebP / PNG / JPEG / AVIF）",
          "自訂壓縮品質滑桿與壓縮率即時比較",
          "單檔下載或一鍵打包 ZIP",
        ]}
        engineHint="Canvas API + ImageBitmap"
      />
    </ToolShell>
  );
}
