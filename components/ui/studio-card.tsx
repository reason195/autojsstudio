import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

export type StudioCardTone =
  | "default"
  | "elevated"
  | "accent"
  | "warn"
  | "danger"
  | "cyan";

export type StudioCardProps = {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  right?: ReactNode;
  tone?: StudioCardTone;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
};

const TONE_STYLE: Record<StudioCardTone, { bg: string; border: string }> = {
  default: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.border },
  elevated: { bg: STUDIO_COLORS.surfaceElevated, border: STUDIO_COLORS.borderStrong },
  accent: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.borderAccent },
  warn: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.warnBorder },
  danger: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.dangerBorder },
  cyan: { bg: STUDIO_COLORS.surface, border: STUDIO_COLORS.cyanBorder },
};

export function StudioCard({
  children,
  title,
  subtitle,
  eyebrow,
  right,
  tone = "default",
  padded = true,
  style,
  contentStyle,
}: StudioCardProps) {
  const palette = TONE_STYLE[tone];
  const hasHeader = Boolean(eyebrow || title || subtitle || right);

  return (
    <View
      style={[
        s.card,
        { backgroundColor: palette.bg, borderColor: palette.border },
        padded && s.padded,
        style,
      ]}
    >
      {hasHeader ? (
        <View style={s.header}>
          <View style={s.headerText}>
            {eyebrow ? (
              <AppText style={s.eyebrow} numberOfLines={1}>
                {eyebrow}
              </AppText>
            ) : null}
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
    borderWidth: 1,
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
  eyebrow: {
    ...TYPO.eyebrow,
    color: STUDIO_COLORS.cyan,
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
