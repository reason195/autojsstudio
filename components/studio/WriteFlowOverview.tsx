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
import type { Project } from "@/lib/autojs/models";
import { describeBlock, getBlockMetadata } from "@/lib/studio/block-editor";

type FlowOverviewProps = {
  project: Project;
  totalBlocks: number;
  onOpenBlocks: () => void;
  onJumpToBlock: (blockId: string) => void;
};

export function FlowOverview({
  project,
  totalBlocks,
  onOpenBlocks,
  onJumpToBlock,
}: FlowOverviewProps) {
  return (
    <View style={s.blocksWrap}>
      {project.root.length === 0 ? (
        <View style={s.emptyState}>
          <Feather name="layers" size={20} color={STUDIO_COLORS.textMuted} />
          <AppText style={s.emptyTitle}>当前空白项目暂无积木</AppText>
          <AppText style={s.emptyDesc}>
            使用上方 AI 改写生成草稿，或打开积木编辑器手动编排步骤。
          </AppText>
          <StudioButton
            label="打开积木编辑器"
            variant="secondary"
            size="sm"
            icon="plus"
            onPress={onOpenBlocks}
          />
        </View>
      ) : (
        <>
          {project.root.map((block, index) => {
            const info = describeBlock(block);
            const meta = getBlockMetadata(block.type);
            const cat = getBlockCategoryColor(meta.category);
            return (
              <Pressable
                key={block.id}
                onPress={() => onJumpToBlock(block.id)}
                accessibilityRole="button"
                accessibilityLabel={`编辑积木 ${info.title}`}
                style={({ pressed }) => [
                  s.blockRow,
                  index === project.root.length - 1 && s.blockRowLast,
                  pressed && s.blockRowPressed,
                ]}
              >
                <View style={[s.blockIndex, { backgroundColor: cat.bg, borderColor: cat.border }]}>
                  <AppText style={[s.blockIndexText, { color: cat.color }]}>
                    {String(index + 1).padStart(2, "0")}
                  </AppText>
                </View>
                <View style={s.blockBody}>
                  <View style={s.blockTitleRow}>
                    <AppText style={s.blockTitle} numberOfLines={1}>
                      {info.title}
                    </AppText>
                    {!info.editable ? (
                      <AppText style={[s.readonlyTag, { color: cat.color }]}>只读</AppText>
                    ) : null}
                  </View>
                  <AppText style={s.blockDetail} numberOfLines={1}>
                    {info.detail}
                  </AppText>
                </View>
                <Feather name="chevron-right" size={16} color={STUDIO_COLORS.textMuted} />
              </Pressable>
            );
          })}
          <View style={s.blocksFoot}>
            <AppText style={s.mutedText}>点击任意积木直达参数编辑与代码高亮</AppText>
            <StudioButton
              label={`完整编辑器（${totalBlocks}）`}
              variant="ghost"
              size="sm"
              iconRight="arrow-right"
              onPress={onOpenBlocks}
            />
          </View>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  blocksWrap: {
    gap: 2,
  },
  blockRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingVertical: 11,
    paddingHorizontal: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.sm,
  },
  blockRowLast: {
    borderBottomWidth: 0,
  },
  blockRowPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  blockIndex: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  blockIndexText: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    fontWeight: "800",
  },
  blockBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  blockTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  blockTitle: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
    flexShrink: 1,
  },
  readonlyTag: {
    ...TYPO.caption,
    fontWeight: "700",
  },
  blockDetail: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  blocksFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: SPACE.sm,
    paddingTop: SPACE.sm,
    marginTop: SPACE.xs,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: SPACE.xl,
    paddingHorizontal: SPACE.md,
    gap: SPACE.sm,
  },
  emptyTitle: {
    ...TYPO.cardTitle,
    color: STUDIO_COLORS.text,
  },
  emptyDesc: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    textAlign: "center",
    maxWidth: 300,
  },
  mutedText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
});
