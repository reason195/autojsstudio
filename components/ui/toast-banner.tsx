import { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

export type ToastTone = "info" | "success" | "warn" | "error";

export type ToastBannerProps = {
  message: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  style?: StyleProp<ViewStyle>;
};

const TONE_META: Record<
  ToastTone,
  { color: string; icon: ComponentProps<typeof Feather>["name"] }
> = {
  info: { color: STUDIO_COLORS.cyan, icon: "info" },
  success: { color: STUDIO_COLORS.accent, icon: "check-circle" },
  warn: { color: STUDIO_COLORS.warn, icon: "alert-triangle" },
  error: { color: STUDIO_COLORS.danger, icon: "alert-circle" },
};

export function ToastBanner({
  message,
  tone = "info",
  actionLabel,
  onAction,
  onDismiss,
  style,
}: ToastBannerProps) {
  if (!message) return null;
  const meta = TONE_META[tone];

  return (
    <View style={[s.banner, { borderLeftColor: meta.color }, style]}>
      <Feather name={meta.icon} size={16} color={meta.color} style={s.icon} />
      <AppText style={s.text}>{message}</AppText>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          hitSlop={6}
          accessibilityRole="button"
          style={({ pressed }) => [s.actionBtn, pressed && s.pressed]}
        >
          <AppText style={[s.actionText, { color: meta.color }]} numberOfLines={1}>
            {actionLabel}
          </AppText>
        </Pressable>
      ) : null}
      {onDismiss ? (
        <Pressable
          onPress={onDismiss}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="关闭提示"
          style={({ pressed }) => [s.closeBtn, pressed && s.pressed]}
        >
          <Feather name="x" size={15} color={STUDIO_COLORS.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderLeftWidth: 3,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
  },
  icon: {
    flexShrink: 0,
  },
  text: {
    ...TYPO.label,
    fontWeight: "500",
    color: STUDIO_COLORS.text,
    flex: 1,
    lineHeight: 18,
  },
  actionBtn: {
    paddingHorizontal: SPACE.sm,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.surface,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    flexShrink: 0,
  },
  actionText: {
    ...TYPO.buttonSm,
  },
  closeBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.sm,
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.72,
  },
});
