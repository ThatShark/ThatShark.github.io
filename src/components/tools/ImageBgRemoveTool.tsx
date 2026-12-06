"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function ImageBgRemoveTool() {
  return (
    <ToolShell
      code="MOD_05"
      category="IMAGE_TOOLS"
      title="AI 去背"
      description="透過本地端 ONNX / WebGPU 模型自動辨識主體並移除背景，輸出透明 PNG。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="ImageBgRemoveTool"
        plannedFeatures={[
          "純瀏覽器端模型推論，圖片不離開本機",
          "前後滑桿對比與邊緣羽化微調",
          "一鍵替換純色背景或匯出透明 PNG",
        ]}
        engineHint="ONNX Runtime Web / WebGPU"
      />
    </ToolShell>
  );
}
