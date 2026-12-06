"use client";

import { ModuleStandbyCard, ToolShell } from "@/components/tools/ToolShell";

export function QuickTranslateTool() {
  return (
    <ToolShell
      code="MOD_10"
      category="TEXT_&_UTILS"
      title="快速翻譯"
      description="極簡雙欄技術文件與多語系快速翻譯工作區，保留程式碼區塊與專有名詞。"
      status="STANDBY"
    >
      <ModuleStandbyCard
        moduleId="QuickTranslateTool"
        plannedFeatures={[
          "左右雙欄即時翻譯與語言自動偵測",
          "自動略過 Markdown 程式碼區塊與變數名稱",
          "自訂個人技術詞彙對照表（Local Storage）",
        ]}
        engineHint="Chrome Built-in Translator / Custom Endpoint"
      />
    </ToolShell>
  );
}
