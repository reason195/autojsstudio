import type { ComponentProps } from "react";
import {
  Platform,
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
} from "react-native";

/**
 * Drop-in replacements for RN `Text` / `TextInput`.
 *
 * Why: on Meizu (Flyme) the implicit default font used to *measure* text differs
 * from the font Flyme actually *draws* with, so measured widths come out too narrow
 * and the tail of the string gets clipped (e.g. "1 项提示" -> "1 项提").
 * Setting an explicit `fontFamily` makes measure and draw use the same typeface.
 * Verified with the TEXT PROBE in the former app/dev/theme-lab.tsx debug route (variant C / F).
 *
 * Any `fontFamily` passed via `style` (e.g. "monospace") still wins because the
 * default is applied first.
 */
const defaults = StyleSheet.create({
  font: Platform.select({ android: { fontFamily: "sans-serif" }, default: {} }),
});

export type AppTextProps = ComponentProps<typeof RNText>;
export type AppTextInputProps = ComponentProps<typeof RNTextInput>;

export function Text({ style, ...rest }: AppTextProps) {
  return <RNText {...rest} style={[defaults.font, style]} />;
}

export function TextInput({ style, ...rest }: AppTextInputProps) {
  return <RNTextInput {...rest} style={[defaults.font, style]} />;
}

export const AppText = Text;
export const AppTextInput = TextInput;
