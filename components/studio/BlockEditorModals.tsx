import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { SheetModal } from "@/components/ui/sheet-modal";
import { StudioButton, type FeatherIconName } from "@/components/ui/studio-button";
import {
  MONO_FONT,
  RADIUS,
  SPACE,
  STUDIO_COLORS,
  TYPO,
  getBlockCategoryColor,
} from "@/constants/studio-theme";
import type { Block } from "@/lib/autojs/models";
import {
  CONTROL_FLOW_EDITABLE_BLOCK_TYPES,
  LINEAR_EDITABLE_BLOCK_TYPES,
  getBlockMetadata,
  type EditableBlockType,
} from "@/lib/studio/block-editor";

export const QUICK_ADD_CHIPS: readonly {
  type: EditableBlockType;
  label: string;
  icon: FeatherIconName;
}[] = [
  { type: "clickSelector", label: "点击控件", icon: "mouse-pointer" },
  { type: "sleep", label: "延时", icon: "clock" },
  { type: "inputText", label: "输入", icon: "type" },
  { type: "back", label: "返回", icon: "corner-up-left" },
];

const ALL_ADDABLE_TYPES: readonly EditableBlockType[] = [
  ...LINEAR_EDITABLE_BLOCK_TYPES,
  ...CONTROL_FLOW_EDITABLE_BLOCK_TYPES,
];

export const ALL_BLOCK_OPTIONS = ALL_ADDABLE_TYPES.map((type) => {
  const meta = getBlockMetadata(type);
  return { value: type, label: meta.title, description: meta.subtitle };
});

export function BlockParamsModal({
  block,
  onClose,
  onSave,
}: {
  block: Block;
  onClose: () => void;
  onSave: (params: Record<string, string | number | boolean | undefined>) => void;
}) {
  const meta = getBlockMetadata(block.type);
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of meta.fields) {
      const value = block.params?.[field.key];
      initial[field.key] = value === undefined ? "" : String(value);
    }
    return initial;
  });

  const handleSave = () => {
    const nextParams: Record<string, string | number | undefined> = {};
    for (const field of meta.fields) {
      const raw = draft[field.key] ?? "";
      if (field.kind === "number") {
        if (raw.trim() !== "") {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) nextParams[field.key] = parsed;
        }
      } else {
        nextParams[field.key] = raw;
      }
    }
    onSave(nextParams);
  };

  return (
    <SheetModal
      visible
      onClose={onClose}
      eyebrow="BLOCK PARAMETERS"
      title={meta.title}
      subtitle={`ID: ${block.id} · ${block.type}`}
      scrollable
      footer={
        <View style={s.modalFooter}>
          <StudioButton variant="ghost" size="md" label="取消" onPress={onClose} />
          <StudioButton
            variant="primary"
            size="md"
            icon="check"
            label="保存参数"
            onPress={handleSave}
          />
        </View>
      }
    >
      {meta.fields.length === 0 ? (
        <AppText style={s.mutedText}>此积木没有可配置参数。</AppText>
      ) : (
        meta.fields.map((field) => (
          <View key={field.key} style={s.fieldGroup}>
            <AppText style={s.fieldLabel}>{field.label}</AppText>
            <AppTextInput
              value={draft[field.key] ?? ""}
              onChangeText={(value) => setDraft((prev) => ({ ...prev, [field.key]: value }))}
              keyboardType={field.kind === "number" ? "numeric" : "default"}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={field.placeholder}
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.input}
            />
          </View>
        ))
      )}
    </SheetModal>
  );
}

export function InsertBlockModal({
  insertAfterTitle,
  onClose,
  onPick,
}: {
  insertAfterTitle: string;
  onClose: () => void;
  onPick: (type: EditableBlockType) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_ADDABLE_TYPES;
    return ALL_ADDABLE_TYPES.filter((type) => {
      const meta = getBlockMetadata(type);
      return (
        type.toLowerCase().includes(q) ||
        meta.title.toLowerCase().includes(q) ||
        meta.subtitle.toLowerCase().includes(q)
      );
    });
  }, [query]);

  return (
    <SheetModal
      visible
      onClose={onClose}
      eyebrow="INSERT BLOCK"
      title="在下方插入积木"
      subtitle={`插入位置：「${insertAfterTitle}」之后`}
      scrollable
    >
      <View style={s.quickRow}>
        {QUICK_ADD_CHIPS.map((chip) => (
          <StudioButton
            key={chip.type}
            variant="secondary"
            size="sm"
            icon={chip.icon}
            label={chip.label}
            onPress={() => onPick(chip.type)}
          />
        ))}
      </View>

      <AppTextInput
        value={query}
        onChangeText={setQuery}
        placeholder="搜索全部 18 种积木…"
        placeholderTextColor={STUDIO_COLORS.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={s.input}
      />

      <View style={s.insertList}>
        {filtered.map((type) => {
          const meta = getBlockMetadata(type);
          const tone = getBlockCategoryColor(meta.category);
          return (
            <Pressable
              key={type}
              onPress={() => onPick(type)}
              style={({ pressed }) => [s.insertOption, pressed && s.insertOptionPressed]}
            >
              <View style={[s.insertDot, { backgroundColor: tone.color }]} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText style={s.insertTitle} numberOfLines={1}>
                  {meta.title}
                </AppText>
                <AppText style={s.insertSub} numberOfLines={1}>
                  {meta.subtitle}
                </AppText>
              </View>
              <AppText style={s.insertTypeTag}>{type}</AppText>
            </Pressable>
          );
        })}
      </View>
    </SheetModal>
  );
}

const s = StyleSheet.create({
  quickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    ...TYPO.label,
    color: STUDIO_COLORS.textSecondary,
  },
  input: {
    minHeight: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  mutedText: {
    ...TYPO.body,
    color: STUDIO_COLORS.textSecondary,
  },
  modalFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: SPACE.sm,
  },
  insertList: {
    gap: SPACE.xs + 2,
  },
  insertOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  insertOptionPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  insertDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  insertTitle: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
  },
  insertSub: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  insertTypeTag: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
});
