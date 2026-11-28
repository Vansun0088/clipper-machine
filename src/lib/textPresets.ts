export interface TextOverlayStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  bgColor: string;
  bgOpacity: number;
  textAlign: "left" | "center" | "right";
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  strokeColor: string;
  strokeWidth: number;
  borderRadius: number;
  boxWidthPct: number; // 20..100
  presetId?: string;
}

export const DEFAULT_TEXT_STYLE: TextOverlayStyle = {
  fontFamily: "Arial",
  fontSize: 38,
  color: "#FFFFFF",
  bgColor: "#000000",
  bgOpacity: 0.65,
  textAlign: "center",
  bold: true,
  italic: false,
  uppercase: false,
  strokeColor: "#000000",
  strokeWidth: 0,
  borderRadius: 8,
  boxWidthPct: 80,
  presetId: "textbox",
};

export function parseTextStyle(raw?: string | null): TextOverlayStyle {
  if (!raw) return { ...DEFAULT_TEXT_STYLE };
  try {
    return { ...DEFAULT_TEXT_STYLE, ...(JSON.parse(raw) as Partial<TextOverlayStyle>) };
  } catch {
    return { ...DEFAULT_TEXT_STYLE };
  }
}

export interface HookPreset {
  id: string;
  label: string;
  sampleText: string;
  style: Partial<TextOverlayStyle>;
}

export const HOOK_PRESETS: HookPreset[] = [
  {
    id: "textbox",
    label: "Text box",
    sampleText: "Your text here",
    style: {
      fontFamily: "Arial",
      color: "#FFFFFF",
      bgColor: "#000000",
      bgOpacity: 0.7,
      bold: true,
      uppercase: false,
      strokeWidth: 0,
      borderRadius: 8,
    },
  },
  {
    id: "pov_white",
    label: "POV text",
    sampleText: "POV: you finally found the perfect tool",
    style: {
      fontFamily: "Arial",
      color: "#111827",
      bgColor: "#FFFFFF",
      bgOpacity: 0.95,
      bold: true,
      uppercase: false,
      strokeWidth: 0,
      borderRadius: 8,
    },
  },
  {
    id: "nobody_talks",
    label: "Nobody talks about",
    sampleText: "Nobody talks about this...",
    style: {
      fontFamily: "Impact",
      color: "#FFFFFF",
      bgColor: "#000000",
      bgOpacity: 0,
      bold: true,
      uppercase: false,
      strokeColor: "#000000",
      strokeWidth: 3,
      textAlign: "left",
    },
  },
  {
    id: "wait_clean",
    label: "Wait for it...",
    sampleText: "wait for it...",
    style: {
      fontFamily: "Georgia",
      color: "#FFFFFF",
      bgColor: "#000000",
      bgOpacity: 0,
      bold: true,
      italic: true,
      uppercase: false,
      strokeColor: "#000000",
      strokeWidth: 2,
      textAlign: "center",
    },
  },
  {
    id: "wait_impact",
    label: "Wait for it 💀",
    sampleText: "WAIT FOR IT 💀",
    style: {
      fontFamily: "Impact",
      color: "#FFFFFF",
      bgColor: "#000000",
      bgOpacity: 0,
      bold: true,
      uppercase: true,
      strokeColor: "#000000",
      strokeWidth: 4,
    },
  },
  {
    id: "red_banner",
    label: "Red banner",
    sampleText: "THIS IS INSANE",
    style: {
      fontFamily: "Impact",
      color: "#FFFFFF",
      bgColor: "#DC2626",
      bgOpacity: 0.95,
      bold: true,
      uppercase: true,
      strokeWidth: 0,
      borderRadius: 6,
    },
  },
  {
    id: "not_planned",
    label: "Not planned",
    sampleText: "THIS WAS NOT PLANNED 😱",
    style: {
      fontFamily: "Arial",
      color: "#111827",
      bgColor: "#FFFFFF",
      bgOpacity: 0.95,
      bold: true,
      uppercase: true,
      strokeWidth: 0,
      borderRadius: 6,
    },
  },
  {
    id: "yellow_impact",
    label: "No way",
    sampleText: "NO WAY THIS HAPPENED",
    style: {
      fontFamily: "Impact",
      color: "#FACC15",
      bgColor: "#000000",
      bgOpacity: 0,
      bold: true,
      uppercase: true,
      strokeColor: "#000000",
      strokeWidth: 4,
    },
  },
];
