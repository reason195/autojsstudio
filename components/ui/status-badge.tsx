import { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { RADIUS, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

export type StatusBadgeTone =
  | "online"
  | "offline"
  | "warn"
  | "error"
  | "accent"
  | "neutral";

export type StatusBadgeProps = {
  label: string;
  tone?: StatusBadgeTone;
  dot?: boolean;
  icon?: ComponentProps<typeof Feather>["name"];
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const TONE_MAP: Record<
  StatusBadgeTone,
  { fg: string; bg: string; border: string; dot: string }
> = {
  online: {
    fg: STUDIO_COLORS.accent,
    bg: STUDIO_COLORS.accentSoft,
    border: STUDIO_COLORS.borderAccent,
    dot: STUDIO_COLORS.accent,
  },
  accent: {
    fg: STUDIO_COLORS.accent,
    bg: STUDIO_COLORS.accentSoft,
    border: STUDIO_COLORS.borderAccent,
    dot: STUDIO_COLORS.accent,
  },
  offline: {
    fg: STUDIO_COLORS.textSecondary,
    bg: STUDIO_COLORS.surfaceElevated,
    border: STUDIO_COLORS.border,
    dot: STUDIO_COLORS.textMuted,
  },
  warn: {
    fg: STUDIO_COLORS.warn,
    bg: STUDIO_COLORS.warnSoft,
    border: STUDIO_COLORS.warnBorder,
    dot: STUDIO_COLORS.warn,
  },
  error: {
    fg: STUDIO_COLORS.danger,
    bg: STUDIO_COLORS.dangerSoft,
    border: STUDIO_COLORS.dangerBorder,
    dot: STUDIO_COLORS.danger,
  },
  neutral: {
    fg: STUDIO_COLORS.textSecondary,
    bg: STUDIO_COLORS.surfaceElevated,
    border: STUDIO_COLORS.border,
    dot: STUDIO_COLORS.textSecondary,
  },
};

export function StatusBadge({
  label,
  tone = "neutral",
  dot = false,
  icon,
  onPress,
  accessibilityLabel,
  style,
}: StatusBadgeProps) {
  const palette = TONE_MAP[tone];
  const inner = (
    <>
      {dot ? <View style={[s.dot, { backgroundColor: palette.dot }]} /> : null}
      {icon ? <Feather name={icon} size={12} color={palette.fg} /> : null}
      <AppText style={[s.text, { color: palette.fg }]} numberOfLines={1}>
        {label}
      </AppText>
    </>
  );

  const containerStyle = [
    s.pill,
    {
      backgroundColor: palette.bg,
      borderColor: palette.border,
    },
    style,
  ];

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        style={({ pressed }) => [
          ...containerStyle,
          pressed && s.pressed,
        ]}
      >
        {inner}
      </Pressable>
    );
  }

  return <View style={containerStyle}>{inner}</View>;
}

const s = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minHeight: 28,
    maxWidth: "100%",
  },
  pressed: {
    opacity: 0.78,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    flexShrink: 0,
  },
  text: {
    ...TYPO.caption,
    fontWeight: "700",
    flexShrink: 1,
  },
});
