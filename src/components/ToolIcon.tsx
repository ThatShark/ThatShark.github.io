import {
  AudioWaveform,
  Dices,
  Eraser,
  FileCode2,
  FileDiff,
  FileDown,
  FileOutput,
  FileStack,
  FileText,
  Image as ImageIcon,
  Languages,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
import type { ToolIconName } from "@/config/workbench";

interface ToolIconProps {
  name: ToolIconName;
  className?: string;
}

export function ToolIcon({ name, className = "h-4 w-4" }: ToolIconProps) {
  switch (name) {
    case "FileStack":
      return <FileStack className={className} />;
    case "FileOutput":
      return <FileOutput className={className} />;
    case "FileDiff":
      return <FileDiff className={className} />;
    case "FileDown":
      return <FileDown className={className} />;
    case "SlidersHorizontal":
      return <SlidersHorizontal className={className} />;
    case "Eraser":
      return <Eraser className={className} />;
    case "Image":
      return <ImageIcon className={className} />;
    case "AudioWaveform":
      return <AudioWaveform className={className} />;
    case "FileText":
      return <FileText className={className} />;
    case "FileCode2":
      return <FileCode2 className={className} />;
    case "Timer":
      return <Timer className={className} />;
    case "Dices":
      return <Dices className={className} />;
    case "Languages":
      return <Languages className={className} />;
  }
}
