import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { SheetModal } from "@/components/ui/sheet-modal";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

/**
 * Compact dropdown: a single-line trigger that opens a bottom sheet (or centered
 * modal on wide screens) with searchable options.
 *
 * - `onOpen` lets callers lazily load options (e.g. fetch model list) on tap.
 * - `allowCustom` lets the user type a value that is not in the list.
 */
export type SelectOption<T extends string = string> = {
  value: T;
  label: string;
  description?: string;
  mono?: boolean;
};

export type SelectProps<T extends string> = {
  label?: string;
  value: T | undefined;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  onOpen?: () => void;
  placeholder?: string;
  title?: string;
  searchable?: boolean;
  allowCustom?: boolean;
  loading?: boolean;
  notice?: string;
  disabled?: boolean;
  mono?: boolean;
  emptyText?: string;
};

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  onOpen,
  placeholder = "请选择",
  title,
  searchable,
  allowCustom,
  loading,
  notice,
  disabled,
  mono,
  emptyText = "没有可选项",
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const current: SelectOption<T> | undefined =
    options.find((option) => option.value === value) ??
    (allowCustom && value ? { value, label: value, mono } : undefined);
  const showSearch = searchable ?? (Boolean(allowCustom) || options.length > 8);

  const filtered = useMemo(() => {
    const q = query.trim();
    const lower = q.toLowerCase();
    const base = lower
      ? options.filter(
          (option) =>
            option.label.toLowerCase().includes(lower) ||
            (option.description ?? "").toLowerCase().includes(lower),
        )
      : options;
    if (allowCustom && q && !options.some((option) => option.value === q)) {
      return [
        { value: q as T, label: `使用“${q}”`, description: "自定义名称" },
        ...base,
      ];
    }
    return base;
  }, [options, query, allowCustom]);

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  const pick = (next: T) => {
    onChange(next);
    close();
  };

  return (
    <View style={s.wrap}>
      {label ? <AppText style={s.label}>{label}</AppText> : null}
      <Pressable
        disabled={disabled}
        onPress={() => {
          setOpen(true);
          onOpen?.();
        }}
        accessibilityRole="button"
        accessibilityLabel={label ?? title ?? placeholder}
        accessibilityState={{ disabled: Boolean(disabled), expanded: open }}
        style={({ pressed }) => [
          s.trigger,
          current && s.triggerActive,
          pressed && !disabled && s.triggerPressed,
          disabled && s.disabled,
        ]}
      >
        <View style={s.triggerBody}>
          <AppText
            style={[
              s.triggerText,
              !current && s.placeholder,
              (current?.mono ?? mono) && current && s.mono,
            ]}
            numberOfLines={1}
          >
            {current?.label ?? placeholder}
          </AppText>
          {current?.description ? (
            <AppText style={s.triggerDesc} numberOfLines={1}>
              {current.description}
            </AppText>
          ) : null}
        </View>
        <Feather name="chevron-down" size={16} color={STUDIO_COLORS.accent} />
      </Pressable>

      <SheetModal
        visible={open}
        onClose={close}
        title={title ?? label ?? "选择"}
        avoidKeyboard
      >
        {showSearch ? (
          <View style={s.searchBox}>
            <Feather name="search" size={15} color={STUDIO_COLORS.textMuted} />
            <AppTextInput
              value={query}
              onChangeText={setQuery}
              placeholder={allowCustom ? "搜索，或直接输入名称" : "搜索选项"}
              placeholderTextColor={STUDIO_COLORS.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => {
                const q = query.trim();
                if (allowCustom && q) pick(q as T);
              }}
              style={s.searchInput}
            />
            {query ? (
              <Pressable
                onPress={() => setQuery("")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="清空搜索"
              >
                <Feather name="x" size={15} color={STUDIO_COLORS.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {loading ? (
          <View style={s.loadingRow}>
            <ActivityIndicator color={STUDIO_COLORS.accent} size="small" />
            <AppText style={s.notice}>正在读取列表…</AppText>
          </View>
        ) : notice ? (
          <AppText style={s.notice}>{notice}</AppText>
        ) : null}

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.value}
          style={s.list}
          contentContainerStyle={s.listContent}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          ListEmptyComponent={
            loading ? undefined : <AppText style={s.empty}>{emptyText}</AppText>
          }
          renderItem={({ item }) => {
            const active = item.value === value;
            return (
              <Pressable
                onPress={() => pick(item.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  s.option,
                  active && s.optionActive,
                  pressed && !active && s.optionPressed,
                ]}
              >
                <View style={s.optionBody}>
                  <AppText
                    style={[
                      s.optionText,
                      active && s.optionTextActive,
                      (item.mono ?? mono) && s.mono,
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </AppText>
                  {item.description ? (
                    <AppText style={s.optionDesc} numberOfLines={2}>
                      {item.description}
                    </AppText>
                  ) : null}
                </View>
                {active ? (
                  <Feather name="check" size={16} color={STUDIO_COLORS.accent} />
                ) : null}
              </Pressable>
            );
          }}
        />
      </SheetModal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  label: {
    ...TYPO.label,
    color: STUDIO_COLORS.textSecondary,
  },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    minHeight: 44,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    paddingHorizontal: SPACE.md,
    paddingVertical: 9,
  },
  triggerActive: {
    borderColor: STUDIO_COLORS.borderAccent,
  },
  triggerPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  disabled: {
    opacity: 0.45,
  },
  triggerBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  triggerText: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
  },
  triggerDesc: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  placeholder: {
    color: STUDIO_COLORS.textMuted,
    fontWeight: "400",
  },
  mono: {
    fontFamily: MONO_FONT,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    minHeight: 42,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
  },
  searchInput: {
    flex: 1,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
    paddingVertical: 8,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  notice: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  list: {
    maxHeight: 360,
  },
  listContent: {
    gap: SPACE.xs,
    paddingBottom: SPACE.xs,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: "transparent",
  },
  optionPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  optionActive: {
    backgroundColor: STUDIO_COLORS.accentSoft,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  optionBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  optionText: {
    ...TYPO.body,
    color: STUDIO_COLORS.text,
  },
  optionTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  optionDesc: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  empty: {
    ...TYPO.label,
    color: STUDIO_COLORS.textMuted,
    textAlign: "center",
    paddingVertical: SPACE.xl,
  },
});
