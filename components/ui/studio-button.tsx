import { Feather } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { AppText } from "@/components/ui/app-text";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

export type FeatherIconName = ComponentProps<typeof Feather>["name"];
export type StudioButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type StudioButtonSize = "sm" | "md";

export type StudioButtonProps = {
  label?: string;
  children?: ReactNode;
  onPress?: () => void;
  variant?: StudioButtonVariant;
  size?: StudioButtonSize;
  icon?: FeatherIconName;
  iconRight?: FeatherIconName;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const VARIANT_STYLES: Record<
  StudioButtonVariant,
  { bg: string; pressedBg: string; border: string; fg: string }
> = {
  primary: {
    bg: STUDIO_COLORS.accent,
    pressedBg: "#B3DF58",
    border: STUDIO_COLORS.accent,
    fg: STUDIO_COLORS.onAccent,
  },
  secondary: {
    bg: STUDIO_COLORS.surfaceElevated,
    pressedBg: STUDIO_COLORS.surfaceHover,
    border: STUDIO_COLORS.borderStrong,
    fg: STUDIO_COLORS.text,
  },
  ghost: {
    bg: "transparent",
    pressedBg: STUDIO_COLORS.surfaceHover,
    border: STUDIO_COLORS.border,
    fg: STUDIO_COLORS.textSecondary,
  },
  danger: {
    bg: STUDIO_COLORS.dangerSoft,
    pressedBg: "rgba(248, 113, 113, 0.22)",
    border: STUDIO_COLORS.dangerBorder,
    fg: STUDIO_COLORS.danger,
  },
};

export function StudioButton({
  label,
  children,
  onPress,
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  loading = false,
  disabled = false,
  fullWidth = false,
  accessibilityLabel,
  style,
}: StudioButtonProps) {
  const palette = VARIANT_STYLES[variant];
  const isDisabled = disabled || loading;
  const isIconOnly = !label && !children && Boolean(icon || iconRight);
  const iconSize = size === "sm" ? 14 : 16;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        s.base,
        size === "sm" ? s.sm : s.md,
        isIconOnly && (size === "sm" ? s.iconOnlySm : s.iconOnlyMd),
        fullWidth && s.fullWidth,
        {
          backgroundColor: pressed && !isDisabled ? palette.pressedBg : palette.bg,
          borderColor: palette.border,
        },
        isDisabled && s.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} size="small" />
      ) : (
        <>
          {icon ? <Feather name={icon} size={iconSize} color={palette.fg} /> : null}
          {label ? (
            <AppText
              style={[size === "sm" ? TYPO.buttonSm : TYPO.button, { color: palette.fg }]}
              numberOfLines={1}
            >
              {label}
            </AppText>
          ) : null}
          {children}
          {iconRight ? (
            <Feather name={iconRight} size={iconSize} color={palette.fg} />
          ) : null}
        </>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    flexShrink: 0,
  },
  sm: {
    minHeight: 36,
    paddingHorizontal: SPACE.md,
    paddingVertical: 6,
  },
  md: {
    minHeight: 42,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  iconOnlySm: {
    width: 36,
    paddingHorizontal: 0,
  },
  iconOnlyMd: {
    width: 42,
    paddingHorizontal: 0,
  },
  fullWidth: {
    width: "100%",
  },
  disabled: {
    opacity: 0.45,
  },
});
