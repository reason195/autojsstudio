import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

export type StudioCardTone = "default" | "elevated" | "accent" | "warn" | "danger" | "cyan";

export type StudioCardProps = {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  /** Kept for backward compatibility; rendered subtly only when explicitly needed. */
  eyebrow?: string;
  right?: ReactNode;
  tone?: StudioCardTone;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
};

const TONE_STYLE: Record<StudioCardTone, { bg: string; border: string; borderWidth: number }> = {
  default: { bg: STUDIO_COLORS.surface, border: "transparent", borderWidth: 0 },
  elevated: { bg: STUDIO_COLORS.surfaceElevated, border: STUDIO_COLORS.border, borderWidth: 1 },
  accent: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.borderAccent, borderWidth: 1 },
  warn: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.warnBorder, borderWidth: 1 },
  danger: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.dangerBorder, borderWidth: 1 },
  cyan: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.cyanBorder, borderWidth: 1 },
};

export function StudioCard({
  children,
  title,
  subtitle,
  right,
  tone = "default",
  padded = true,
  style,
  contentStyle,
}: StudioCardProps) {
  const palette = TONE_STYLE[tone];
  const hasHeader = Boolean(title || subtitle || right);

  return (
    <View
      style={[
        s.card,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: palette.borderWidth,
        },
        padded && s.padded,
        style,
      ]}
    >
      {hasHeader ? (
        <View style={s.header}>
          <View style={s.headerText}>
            {title ? (
              <AppText style={s.title} numberOfLines={2}>
                {title}
              </AppText>
            ) : null}
            {subtitle ? (
              <AppText style={s.subtitle} numberOfLines={2}>
                {subtitle}
              </AppText>
            ) : null}
          </View>
          {right ? <View style={s.right}>{right}</View> : null}
        </View>
      ) : null}
      <View style={[s.content, contentStyle]}>{children}</View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: RADIUS.lg,
    gap: SPACE.md,
  },
  padded: {
    padding: SPACE.lg,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: SPACE.md,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  title: {
    ...TYPO.cardTitle,
    color: STUDIO_COLORS.text,
  },
  subtitle: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  right: {
    flexShrink: 0,
    alignItems: "flex-end",
  },
  content: {
    gap: SPACE.sm,
  },
});
