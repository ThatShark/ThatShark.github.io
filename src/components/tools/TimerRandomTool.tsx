"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function TimerRandomTool() {
  return (
    <ToolShell
      code="MOD_09"
      category="TEXT_&_UTILS"
      title="計時與隨機"
      description="番茄鐘倒數計時器、高精度碼錶、隨機抽籤與密碼 / UUID 產生器。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="TimerRandomTool"
        plannedFeatures={[
          "自訂工作 / 休息區間番茄鐘與本地提示音",
          "多項目名單隨機抽取與分組",
          "Crypto-safe 隨機密碼與 UUID v4 批次產生",
        ]}
        engineHint="Web Crypto API + Performance Timer"
      />
    </ToolShell>
  );
}
