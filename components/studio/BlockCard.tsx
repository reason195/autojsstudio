import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import {
  MONO_FONT,
  RADIUS,
  SPACE,
  STUDIO_COLORS,
  TYPO,
  getBlockCategoryColor,
} from "@/constants/studio-theme";
import type { BlockLineRange } from "@/lib/autojs/codegen";
import type { Block } from "@/lib/autojs/models";
import { describeBlock, getBlockMetadata, type BlockSlotKey } from "@/lib/studio/block-editor";

type BlockCardProps = {
  block: Block;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  selected: boolean;
  range?: BlockLineRange;
  onPress: () => void;
  onOpenSlot: (slot: BlockSlotKey) => void;
  onMove: (direction: "up" | "down") => void;
  onDuplicate: () => void;
  onInsert: () => void;
  onDelete: () => void;
};

export function BlockCard({
  block,
  index,
  isFirst,
  isLast,
  selected,
  range,
  onPress,
  onOpenSlot,
  onMove,
  onDuplicate,
  onInsert,
  onDelete,
}: BlockCardProps) {
  const info = describeBlock(block);
  const meta = getBlockMetadata(block.type);
  const tone = getBlockCategoryColor(meta.category);

  return (
    <View style={[s.blockCard, { borderLeftColor: tone.color }, selected && s.blockCardSelected]}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [s.blockMain, pressed && s.blockMainPressed]}
        accessibilityRole="button"
        accessibilityLabel={`${info.title}，点击选中或编辑参数`}
      >
        <View style={[s.blockIndex, { backgroundColor: tone.bg, borderColor: tone.border }]}>
          <AppText style={[s.blockIndexText, { color: tone.color }]}>
            {String(index + 1).padStart(2, "0")}
          </AppText>
        </View>
        <View style={s.blockContent}>
          <View style={s.blockTitleRow}>
            <AppText style={s.blockTitle} numberOfLines={1}>
              {info.title}
            </AppText>
            {range ? (
              <AppText style={s.lineTag}>
                L{range.startLine}
                {range.endLine > range.startLine ? `-${range.endLine}` : ""}
              </AppText>
            ) : null}
          </View>
          <AppText style={s.blockDetail} numberOfLines={2}>
            {info.detail}
          </AppText>
        </View>
        <Feather
          name={meta.editable ? (meta.fields.length ? "sliders" : "check") : "lock"}
          size={15}
          color={selected ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted}
        />
      </Pressable>

      {info.slots.length > 0 ? (
        <View style={s.slotRow}>
          {info.slots.map((slot) => (
            <Pressable
              key={slot}
              onPress={() => onOpenSlot(slot)}
              style={({ pressed }) => [s.slotBtn, pressed && s.slotBtnPressed]}
            >
              <Feather name="corner-down-right" size={13} color={STUDIO_COLORS.warn} />
              <AppText style={s.slotBtnText}>
                进入 {slot}（{block[slot]?.length ?? 0}）
              </AppText>
              <Feather name="chevron-right" size={13} color={STUDIO_COLORS.warn} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={s.actionBar}>
        <View style={s.actionGroupLeft}>
          <StudioButton
            variant="ghost"
            size="sm"
            icon="chevron-up"
            accessibilityLabel="上移积木"
            disabled={isFirst}
            onPress={() => onMove("up")}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="chevron-down"
            accessibilityLabel="下移积木"
            disabled={isLast}
            onPress={() => onMove("down")}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="copy"
            accessibilityLabel="复制积木"
            onPress={onDuplicate}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="plus-circle"
            label="下方插入"
            onPress={onInsert}
          />
        </View>
        <StudioButton
          variant="danger"
          size="sm"
          icon="trash-2"
          accessibilityLabel="删除积木"
          onPress={onDelete}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  blockCard: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderLeftWidth: 3,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  blockCardSelected: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  blockMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    borderRadius: RADIUS.sm,
  },
  blockMainPressed: { opacity: 0.82 },
  blockIndex: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  blockIndexText: { ...TYPO.caption, fontFamily: MONO_FONT, fontWeight: "800" },
  blockContent: { flex: 1, minWidth: 0, gap: 3 },
  blockTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  blockTitle: { ...TYPO.bodyMedium, color: STUDIO_COLORS.text, flex: 1 },
  lineTag: { ...TYPO.caption, fontFamily: MONO_FONT, color: STUDIO_COLORS.textMuted },
  blockDetail: { ...TYPO.caption, color: STUDIO_COLORS.textSecondary, lineHeight: 17 },
  slotRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  slotBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.warnBorder,
    backgroundColor: STUDIO_COLORS.warnSoft,
  },
  slotBtnPressed: { opacity: 0.78 },
  slotBtnText: { ...TYPO.buttonSm, color: STUDIO_COLORS.warn },
  actionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  actionGroupLeft: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: SPACE.xs + 2,
    flex: 1,
  },
});
