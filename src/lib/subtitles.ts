export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  sizePreset: "S" | "M" | "L";
  color: string; // hex #RRGGBB
  bgColor: string; // hex #RRGGBB
  bgOpacity: number; // 0..1
  outlineColor: string; // hex #RRGGBB
  position: "bottom" | "middle" | "top" | "custom";
  posX: number; // 0..100 %
  posY: number; // 0..100 %
  maxCharsPerLine: number;
  uppercase?: boolean;
  italic?: boolean;
  preset?: string;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontFamily: "Arial",
  fontSize: 44,
  sizePreset: "M",
  color: "#FFFFFF",
  bgColor: "#000000",
  bgOpacity: 0.55,
  outlineColor: "#000000",
  position: "bottom",
  posX: 50,
  posY: 82,
  maxCharsPerLine: 28,
  uppercase: false,
  italic: false,
  preset: "textbox",
};

export interface CaptionPreset {
  id: string;
  label: string;
  sample: string;
  style: Partial<SubtitleStyle>;
}

export const CAPTION_PRESETS: CaptionPreset[] = [
  {
    id: "hormozi",
    label: "Hormozi",
    sample: "AA",
    style: {
      fontFamily: "Impact",
      color: "#FACC15",
      bgColor: "#000000",
      bgOpacity: 0,
      outlineColor: "#000000",
      uppercase: true,
      italic: false,
    },
  },
  {
    id: "one_word",
    label: "One word",
    sample: "AA",
    style: {
      fontFamily: "Impact",
      color: "#FFFFFF",
      bgColor: "#000000",
      bgOpacity: 0,
      outlineColor: "#000000",
      uppercase: true,
      italic: false,
    },
  },
  {
    id: "reel_hook",
    label: "Reel hook",
    sample: "Hook",
    style: {
      fontFamily: "Arial",
      color: "#FFFFFF",
      bgColor: "#111827",
      bgOpacity: 0.88,
      outlineColor: "#000000",
      uppercase: false,
      italic: false,
    },
  },
  {
    id: "editorial",
    label: "Editorial",
    sample: "insane",
    style: {
      fontFamily: "Georgia",
      color: "#FFFFFF",
      bgColor: "#000000",
      bgOpacity: 0,
      outlineColor: "#000000",
      uppercase: false,
      italic: true,
    },
  },
  {
    id: "textbox",
    label: "Text box",
    sample: "Box",
    style: {
      fontFamily: "Arial",
      color: "#FFFFFF",
      bgColor: "#000000",
      bgOpacity: 0.72,
      outlineColor: "#000000",
      uppercase: false,
      italic: false,
    },
  },
  {
    id: "glide",
    label: "Glide",
    sample: "AA",
    style: {
      fontFamily: "Arial",
      color: "#FFFFFF",
      bgColor: "#EC4899",
      bgOpacity: 0.92,
      outlineColor: "#000000",
      uppercase: false,
      italic: false,
    },
  },
  {
    id: "neon_green",
    label: "Neon green",
    sample: "AA",
    style: {
      fontFamily: "Impact",
      color: "#4ADE80",
      bgColor: "#000000",
      bgOpacity: 0,
      outlineColor: "#000000",
      uppercase: true,
      italic: false,
    },
  },
  {
    id: "neon_yellow",
    label: "Neon yellow",
    sample: "AA",
    style: {
      fontFamily: "Impact",
      color: "#FDE047",
      bgColor: "#000000",
      bgOpacity: 0,
      outlineColor: "#000000",
      uppercase: true,
      italic: false,
    },
  },
  {
    id: "candy",
    label: "Candy",
    sample: "AA",
    style: {
      fontFamily: "Arial",
      color: "#F472B6",
      bgColor: "#000000",
      bgOpacity: 0,
      outlineColor: "#000000",
      uppercase: true,
      italic: false,
    },
  },
];

export function parseSubtitleStyle(raw?: string | null): SubtitleStyle {
  if (!raw) return { ...DEFAULT_SUBTITLE_STYLE };
  try {
    return { ...DEFAULT_SUBTITLE_STYLE, ...(JSON.parse(raw) as Partial<SubtitleStyle>) };
  } catch {
    return { ...DEFAULT_SUBTITLE_STYLE };
  }
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(rem, 3)}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(",", ".");
}

function formatAssTime(sec: number): string {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const rem = cs % 100;
  return `${h}:${pad(m)}:${pad(s)}.${pad(rem)}`;
}

function hexToAssColor(hex: string, alpha01 = 1): string {
  const clean = hex.replace("#", "").padStart(6, "0");
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  const aa = Math.round((1 - Math.max(0, Math.min(1, alpha01))) * 255)
    .toString(16)
    .toUpperCase()
    .padStart(2, "0");
  return `&H${aa}${b}${g}${r}`.toUpperCase();
}

export function wrapSubtitleText(text: string, maxChars: number): string {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += " " + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.join("\n");
}

export function formatSrt(
  items: Array<{ startTime: number; endTime: number; text: string }>
): string {
  return items
    .map(
      (s, i) =>
        `${i + 1}\n${formatSrtTime(s.startTime)} --> ${formatSrtTime(s.endTime)}\n${s.text.trim()}`
    )
    .join("\n\n");
}

export function formatVtt(
  items: Array<{ startTime: number; endTime: number; text: string }>
): string {
  const body = items
    .map(
      (s) =>
        `${formatVttTime(s.startTime)} --> ${formatVttTime(s.endTime)}\n${s.text.trim()}`
    )
    .join("\n\n");
  return `WEBVTT\n\n${body}`;
}

export interface TextOverlayAssInput {
  content: string;
  startTime: number;
  endTime: number;
  xPct: number;
  yPct: number;
  scale: number;
  rotation: number;
  fontFamily: string;
  fontSize: number;
  color: string;
  bgColor: string;
  bgOpacity: number;
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  boxWidthPct: number;
  textAlign: "left" | "center" | "right";
}

export function expandOneWordSubtitles(
  items: Array<{ startTime: number; endTime: number; text: string; words?: string }>
): Array<{ startTime: number; endTime: number; text: string }> {
  const result: Array<{ startTime: number; endTime: number; text: string }> = [];

  for (const s of items) {
    let parsedWords: Array<{ word: string; start: number; end: number }> = [];
    if (s.words) {
      try {
        const arr = JSON.parse(s.words);
        if (Array.isArray(arr)) parsedWords = arr;
      } catch {
        // ignore invalid words JSON
      }
    }

    if (parsedWords.length > 0) {
      for (let i = 0; i < parsedWords.length; i++) {
        const w = parsedWords[i];
        const wordText = (w.word || "").trim();
        if (!wordText) continue;
        const start = typeof w.start === "number" ? w.start : s.startTime;
        const nextStart = parsedWords[i + 1]?.start;
        const end =
          typeof w.end === "number" && w.end > start
            ? w.end
            : typeof nextStart === "number" && nextStart > start
            ? nextStart
            : Math.max(start + 0.15, s.endTime);
        result.push({ startTime: start, endTime: end, text: wordText });
      }
    } else {
      const tokens = s.text.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 0) continue;
      const total = Math.max(0.2, s.endTime - s.startTime);
      const step = total / tokens.length;
      for (let i = 0; i < tokens.length; i++) {
        result.push({
          startTime: s.startTime + i * step,
          endTime: s.startTime + (i + 1) * step,
          text: tokens[i],
        });
      }
    }
  }

  return result;
}

export function buildCombinedAss(
  subtitles: Array<{ startTime: number; endTime: number; text: string; words?: string }>,
  subStyle: SubtitleStyle | null,
  textOverlays: TextOverlayAssInput[],
  targetW: number,
  targetH: number,
  clipStartTime = 0
): string {
  const styles: string[] = [];
  const events: string[] = [];

  if (subStyle && subtitles.length > 0) {
    const primary = hexToAssColor(subStyle.color, 1);
    const outline = hexToAssColor(subStyle.outlineColor, 1);
    const back = hexToAssColor(subStyle.bgColor, subStyle.bgOpacity);
    const borderStyle = subStyle.bgOpacity > 0.05 ? 3 : 1;
    const italicFlag = subStyle.italic ? -1 : 0;
    const scaledSubFs = Math.round(subStyle.fontSize * (targetW / 680));
    const posX = Math.round(((subStyle.posX ?? 50) / 100) * targetW);
    const posY = Math.round(((subStyle.posY ?? 82) / 100) * targetH);

    styles.push(
      `Style: Default,${subStyle.fontFamily || "Arial"},${scaledSubFs},${primary},${primary},${outline},${back},-1,${italicFlag},0,0,100,100,0,0,${borderStyle},3,1,5,40,40,20,1`
    );

    const effectiveSubs =
      subStyle.preset === "one_word"
        ? expandOneWordSubtitles(subtitles)
        : subtitles;

    for (const s of effectiveSubs) {
      const start = Math.max(0, s.startTime - clipStartTime);
      const end = Math.max(0, s.endTime - clipStartTime);
      if (end <= 0 || end <= start) continue;
      const rawText = subStyle.uppercase ? s.text.toUpperCase() : s.text;
      const wrapped = wrapSubtitleText(rawText, subStyle.maxCharsPerLine).replace(
        /\n/g,
        "\\N"
      );
      events.push(
        `Dialogue: 0,${formatAssTime(start)},${formatAssTime(end)},Default,,0,0,0,,{\\pos(${posX},${posY})}${wrapped}`
      );
    }
  }

  textOverlays.forEach((ov, idx) => {
    const start = Math.max(0, ov.startTime - clipStartTime);
    const end = Math.max(0, ov.endTime - clipStartTime);
    if (end <= 0 || end <= start || !ov.content.trim()) return;

    const styleName = `Text${idx}`;
    const primary = hexToAssColor(ov.color, 1);
    const hasBg = ov.bgOpacity > 0.05;
    // In ASS BorderStyle=3, OutlineColour is the box fill color
    const boxCol = hexToAssColor(ov.bgColor, ov.bgOpacity);
    const outlineCol = hasBg ? boxCol : hexToAssColor("#000000", 1);
    const borderStyle = hasBg ? 3 : 1;
    const boldFlag = ov.bold ? -1 : 0;
    const italicFlag = ov.italic ? -1 : 0;
    const alignCode = ov.textAlign === "left" ? 4 : ov.textAlign === "right" ? 6 : 5;
    const scaledFs = Math.round(ov.fontSize * (targetW / 680) * ov.scale);
    const outlineWidth = hasBg ? Math.max(10, Math.round(scaledFs * 0.28)) : 2;

    styles.push(
      `Style: ${styleName},${ov.fontFamily || "Arial"},${scaledFs},${primary},${primary},${outlineCol},${boxCol},${boldFlag},${italicFlag},0,0,100,100,0,0,${borderStyle},${outlineWidth},0,${alignCode},30,30,20,1`
    );

    const posX = Math.round((ov.xPct / 100) * targetW);
    const posY = Math.round((ov.yPct / 100) * targetH);
    const maxChars = Math.max(10, Math.round((ov.boxWidthPct / 100) * 32));
    const rawText = ov.uppercase ? ov.content.toUpperCase() : ov.content;
    const wrapped = wrapSubtitleText(rawText, maxChars).replace(/\n/g, "\\N");
    const rotTag = ov.rotation ? `\\frz${-ov.rotation}` : "";

    events.push(
      `Dialogue: 1,${formatAssTime(start)},${formatAssTime(end)},${styleName},,0,0,0,,{\\pos(${posX},${posY})${rotTag}}${wrapped}`
    );
  });

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${targetW}
PlayResY: ${targetH}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join("\n")}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join("\n")}
`;
}
