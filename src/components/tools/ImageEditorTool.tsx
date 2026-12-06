"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function ImageEditorTool() {
  return (
    <ToolShell
      code="MOD_04"
      category="IMAGE_TOOLS"
      title="圖片編輯器"
      description="裁切、縮放、旋轉、翻轉、基本色彩調整與幾何標註，免安裝即時輸出。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="ImageEditorTool"
        plannedFeatures={[
          "自由比例與固定長寬比裁切（1:1 / 16:9 / 4:3）",
          "精準像素縮放與 EXIF 資訊清除",
          "箭頭、框線與馬賽克遮蔽標註",
        ]}
        engineHint="HTML5 Canvas / OffscreenCanvas"
      />
    </ToolShell>
  );
}
