import {
  AudioWaveform,
  Eraser,
  FileDiff,
  FileOutput,
  FileStack,
  FileText,
  Image as ImageIcon,
  Languages,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
import type { ToolDefinition } from "@/config/workbench";

interface ToolIconProps {
  name: ToolDefinition["iconName"];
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
    case "Timer":
      return <Timer className={className} />;
    case "Languages":
      return <Languages className={className} />;
  }
}
