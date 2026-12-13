import { Platform } from "react-native";

export const MONO_FONT =
  Platform.select({
    ios: "Menlo",
    android: "monospace",
    web: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
    default: "monospace",
  }) ?? "monospace";

/**
 * Single source of truth for AutoJs6 Mobile Studio ("Obsidian × Acid Lime").
 * Restraint-first dark developer surfaces with crisp translucent hairlines and
 * high-signal acid lime reserved for primary actions, active states, and live indicators.
 */
export const STUDIO_COLORS = {
  bg: "#0A0D0C",
  surface: "#111615",
  surfaceElevated: "#171E1C",
  surfaceHover: "#1D2623",
  codeBg: "#070A09",

  border: "rgba(255, 255, 255, 0.08)",
  borderStrong: "rgba(255, 255, 255, 0.14)",
  borderAccent: "rgba(198, 243, 106, 0.45)",

  accent: "#C6F36A",
  accentSoft: "rgba(198, 243, 106, 0.12)",
  onAccent: "#0A0D0C",

  cyan: "#5EEAD4",
  cyanSoft: "rgba(94, 234, 212, 0.12)",
  cyanBorder: "rgba(94, 234, 212, 0.35)",

  warn: "#FBBF24",
  warnSoft: "rgba(251, 191, 36, 0.12)",
  warnBorder: "rgba(251, 191, 36, 0.38)",

  danger: "#F87171",
  dangerSoft: "rgba(248, 113, 113, 0.12)",
  dangerBorder: "rgba(248, 113, 113, 0.4)",

  text: "#F3F7F4",
  textSecondary: "#9FB0A7",
  textMuted: "#6E8077",
  codeText: "#CBD8D0",

  backdrop: "rgba(4, 7, 6, 0.76)",
} as const;

export const TYPO = {
  pageTitle: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: "700" as const,
    letterSpacing: -0.3,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: "700" as const,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "400" as const,
  },
  bodyMedium: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600" as const,
  },
  code: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: MONO_FONT,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600" as const,
  },
  eyebrow: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "700" as const,
    letterSpacing: 1.1,
  },
  caption: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "400" as const,
  },
  button: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700" as const,
  },
  buttonSm: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700" as const,
  },
} as const;

export const SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const RADIUS = {
  sm: 8,
  md: 10,
  lg: 14,
  xl: 18,
  pill: 999,
} as const;

export const LAYOUT = {
  wideBreakpoint: 900,
  sheetCenterBreakpoint: 768,
  maxContentWidth: 1080,
  railWidth: 68,
  headerHeight: 42,
  dockHeight: 46,
} as const;

export type BlockCategoryKey = "linear" | "control" | "readonly";

export const BLOCK_CATEGORY_COLORS: Record<
  BlockCategoryKey,
  { color: string; bg: string; border: string; label: string }
> = {
  linear: {
    color: STUDIO_COLORS.accent,
    bg: STUDIO_COLORS.accentSoft,
    border: STUDIO_COLORS.borderAccent,
    label: "动作",
  },
  control: {
    color: STUDIO_COLORS.warn,
    bg: STUDIO_COLORS.warnSoft,
    border: STUDIO_COLORS.warnBorder,
    label: "控制流",
  },
  readonly: {
    color: STUDIO_COLORS.cyan,
    bg: STUDIO_COLORS.cyanSoft,
    border: STUDIO_COLORS.cyanBorder,
    label: "只读",
  },
};

export function getBlockCategoryColor(category: string) {
  if (category === "control") return BLOCK_CATEGORY_COLORS.control;
  if (category === "readonly") return BLOCK_CATEGORY_COLORS.readonly;
  return BLOCK_CATEGORY_COLORS.linear;
}
