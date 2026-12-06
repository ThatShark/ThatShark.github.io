"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function AudioEditorTool() {
  return (
    <ToolShell
      code="MOD_07"
      category="AUDIO_TOOLS"
      title="音頻剪輯台"
      description="波形視覺化檢視、區段裁剪、音量標準化、淡入淡出與 WAV / MP3 匯出。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="AudioEditorTool"
        plannedFeatures={[
          "互動式波形圖與毫秒級起訖點微調",
          "剪裁、淡入 / 淡出與倍速調整",
          "純前端音訊編碼匯出",
        ]}
        engineHint="Web Audio API + FFmpeg.wasm"
      />
    </ToolShell>
  );
}
