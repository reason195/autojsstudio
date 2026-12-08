import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";

import { Text, TextInput } from "@/components/ui/app-text";
import { useKeyboardHeight } from "@/components/ui/keyboard-aware";

/**
 * Compact dropdown: a single-line trigger that opens a bottom sheet with the
 * options (searchable when the list is long). Replaces wrapping chip rows so
 * long option lists don't push the page down.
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

type Props<T extends string> = {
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

const C = {
  bg: "#09100E",
  panel: "#111B18",
  panel2: "#17231F",
  line: "#263630",
  lime: "#C6F36A",
  text: "#F2F5EF",
  muted: "#96A69D",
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
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const keyboardHeight = useKeyboardHeight();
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
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TouchableOpacity
        disabled={disabled}
        onPress={() => {
          setOpen(true);
          onOpen?.();
        }}
        activeOpacity={0.8}
        style={[s.trigger, current && s.triggerActive, disabled && s.disabled]}
      >
        <View style={s.triggerBody}>
          <Text
            style={[s.triggerText, !current && s.placeholder, (current?.mono ?? mono) && current && s.mono]}
            numberOfLines={1}
          >
            {current?.label ?? placeholder}
          </Text>
          {current?.description ? (
            <Text style={s.triggerDesc} numberOfLines={1}>
              {current.description}
            </Text>
          ) : null}
        </View>
        <Text style={s.caret}>▾</Text>
      </TouchableOpacity>

      <Modal transparent visible={open} animationType="slide" onRequestClose={close}>
        <View style={[s.root, { paddingBottom: keyboardHeight }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <View style={s.sheet}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle} numberOfLines={1}>
                {title ?? label ?? "选择"}
              </Text>
              <TouchableOpacity onPress={close} hitSlop={10}>
                <Text style={s.close}>关闭</Text>
              </TouchableOpacity>
            </View>
            {showSearch ? (
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={allowCustom ? "搜索，或直接输入名称" : "搜索"}
                placeholderTextColor="#65766E"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => {
                  const q = query.trim();
                  if (allowCustom && q) pick(q as T);
                }}
                style={s.search}
              />
            ) : null}
            {loading ? (
              <View style={s.loadingRow}>
                <ActivityIndicator color={C.lime} size="small" />
                <Text style={s.notice}>正在读取列表…</Text>
              </View>
            ) : notice ? (
              <Text style={s.notice}>{notice}</Text>
            ) : null}
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.value}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={loading ? undefined : <Text style={s.empty}>{emptyText}</Text>}
              renderItem={({ item }) => {
                const active = item.value === value;
                return (
                  <TouchableOpacity
                    onPress={() => pick(item.value)}
                    style={[s.option, active && s.optionActive]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[s.optionText, active && s.optionTextActive, (item.mono ?? mono) && s.mono]}
                        numberOfLines={1}
                      >
                        {item.label}
                      </Text>
                      {item.description ? (
                        <Text style={s.optionDesc} numberOfLines={2}>
                          {item.description}
                        </Text>
                      ) : null}
                    </View>
                    {active ? <Text style={s.check}>✓</Text> : null}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 6 },
  label: { color: C.muted, fontSize: 10, fontWeight: "700" },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 42,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 9,
    backgroundColor: C.bg,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  triggerActive: { borderColor: C.lime + "66" },
  disabled: { opacity: 0.5 },
  triggerBody: { flex: 1, gap: 2 },
  triggerText: { color: C.text, fontSize: 12, fontWeight: "600" },
  triggerDesc: { color: C.muted, fontSize: 9 },
  placeholder: { color: "#65766E", fontWeight: "400" },
  mono: { fontFamily: "monospace" },
  caret: { color: C.lime, fontSize: 12 },
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: "#000000AA" },
  sheet: {
    maxHeight: "72%",
    backgroundColor: C.panel,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    borderColor: C.line,
    padding: 14,
    paddingBottom: 28,
    gap: 10,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  sheetTitle: { flex: 1, color: C.text, fontSize: 15, fontWeight: "700" },
  close: { color: C.lime, fontSize: 12, fontWeight: "700" },
  search: {
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    color: C.text,
    fontSize: 12,
  },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  notice: { color: C.muted, fontSize: 10, lineHeight: 15 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  optionActive: { backgroundColor: C.lime + "14", borderBottomColor: "transparent" },
  optionText: { color: C.text, fontSize: 12 },
  optionTextActive: { color: C.lime, fontWeight: "700" },
  optionDesc: { color: C.muted, fontSize: 10, lineHeight: 14, marginTop: 2 },
  check: { color: C.lime, fontSize: 13, fontWeight: "800" },
  empty: { color: C.muted, fontSize: 11, textAlign: "center", paddingVertical: 20 },
});
