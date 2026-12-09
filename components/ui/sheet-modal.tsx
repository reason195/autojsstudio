import { Feather } from "@expo/vector-icons";
import type { ReactNode } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/ui/app-text";
import { useKeyboardHeight } from "@/components/ui/keyboard-aware";
import { LAYOUT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

export type SheetModalProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  headerRight?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  maxWidth?: number;
  avoidKeyboard?: boolean;
  scrollable?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
};

export function SheetModal({
  visible,
  onClose,
  title,
  subtitle,
  eyebrow,
  headerRight,
  footer,
  children,
  maxWidth = 580,
  avoidKeyboard = true,
  scrollable = false,
  contentStyle,
}: SheetModalProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const isCentered = width >= LAYOUT.sheetCenterBreakpoint;
  const bottomInset = isCentered
    ? SPACE.lg
    : Math.max(insets.bottom + SPACE.md, SPACE.xl);

  return (
    <Modal
      transparent
      visible={visible}
      animationType={isCentered ? "fade" : "slide"}
      onRequestClose={onClose}
    >
      <View
        style={[
          s.root,
          isCentered ? s.rootCentered : s.rootBottom,
          avoidKeyboard && keyboardHeight > 0 ? { paddingBottom: keyboardHeight } : null,
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="关闭弹窗"
        />
        <View
          style={[
            s.sheet,
            isCentered
              ? [s.sheetCentered, { maxWidth }]
              : [s.sheetBottom, { paddingBottom: bottomInset }],
          ]}
        >
          {!isCentered ? (
            <View style={s.handleWrap}>
              <View style={s.handle} />
            </View>
          ) : null}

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
            {headerRight ? <View style={s.headerRight}>{headerRight}</View> : null}
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="关闭"
              style={({ pressed }) => [s.closeBtn, pressed && s.closeBtnPressed]}
            >
              <Feather name="x" size={18} color={STUDIO_COLORS.textSecondary} />
            </Pressable>
          </View>

          {scrollable ? (
            <ScrollView
              style={s.scroll}
              contentContainerStyle={[s.scrollContent, contentStyle]}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {children}
            </ScrollView>
          ) : (
            <View style={[s.body, contentStyle]}>{children}</View>
          )}

          {footer ? <View style={s.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: STUDIO_COLORS.backdrop,
  },
  rootBottom: {
    justifyContent: "flex-end",
  },
  rootCentered: {
    justifyContent: "center",
    alignItems: "center",
    padding: SPACE.lg,
  },
  sheet: {
    width: "100%",
    backgroundColor: STUDIO_COLORS.surface,
    borderColor: STUDIO_COLORS.borderStrong,
    borderWidth: 1,
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
  },
  sheetBottom: {
    maxHeight: "86%",
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    borderBottomWidth: 0,
  },
  sheetCentered: {
    maxHeight: "86%",
    borderRadius: RADIUS.xl,
    paddingBottom: SPACE.lg,
  },
  handleWrap: {
    alignItems: "center",
    paddingBottom: 2,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: STUDIO_COLORS.borderStrong,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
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
    ...TYPO.pageTitle,
    color: STUDIO_COLORS.text,
  },
  subtitle: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  headerRight: {
    flexShrink: 0,
    alignSelf: "center",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  closeBtnPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    gap: SPACE.md,
    paddingBottom: SPACE.xs,
  },
  body: {
    flexShrink: 1,
    gap: SPACE.md,
  },
  footer: {
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
});
