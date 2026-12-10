import { StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import type { BlockDiffItem } from "@/lib/studio/block-diff";

type AiDiffCardProps = {
  diff: NonNullable<AiRewriteDiffState>;
  expanded: boolean;
  items: BlockDiffItem[];
  onToggle: () => void;
  onDismiss: () => void;
  onUndo: () => void;
};

export function AiDiffCard({
  diff: activeDiff,
  expanded: diffExpanded,
  items: diffItems,
  onToggle,
  onDismiss,
  onUndo,
}: AiDiffCardProps) {
  const delta = activeDiff.diff.afterTotalCount - activeDiff.diff.beforeTotalCount;
  const deltaLabel = delta > 0 ? `+${delta} 块` : delta < 0 ? `${delta} 块` : "块数不变";

  return (
    <StudioCard
      tone="accent"
      eyebrow="AI DIFF SUMMARY"
      title={activeDiff.summary}
      subtitle={`积木数 ${activeDiff.diff.beforeTotalCount} → ${activeDiff.diff.afterTotalCount}（${deltaLabel}）`}
      right={
        <StudioButton
          variant="ghost"
          size="sm"
          icon={diffExpanded ? "chevron-up" : "chevron-down"}
          accessibilityLabel={diffExpanded ? "收起变更明细" : "展开变更明细"}
          onPress={onToggle}
        />
      }
    >
      {diffExpanded ? (
        diffItems.length === 0 ? (
          <AppText style={s.mutedText}>仅调整了顺序或元信息，积木内容无增删。</AppText>
        ) : (
          <View style={s.diffList}>
            {diffItems.slice(0, 8).map((item, idx) => {
              const badgeColor =
                item.kind === "added"
                  ? STUDIO_COLORS.accent
                  : item.kind === "modified"
                    ? STUDIO_COLORS.cyan
                    : STUDIO_COLORS.danger;
              const prefix = item.kind === "added" ? "+" : item.kind === "modified" ? "~" : "-";
              return (
                <View key={`${item.kind}-${idx}`} style={s.diffRow}>
                  <AppText style={[s.diffPrefix, { color: badgeColor }]}>{prefix}</AppText>
                  <View style={s.diffTextWrap}>
                    <AppText style={s.diffLabel} numberOfLines={1}>
                      {item.label}
                    </AppText>
                    <AppText style={s.diffDetail} numberOfLines={1}>
                      {item.detail}
                    </AppText>
                  </View>
                </View>
              );
            })}
            {diffItems.length > 8 ? (
              <AppText style={s.mutedText}>另有 {diffItems.length - 8} 项变更…</AppText>
            ) : null}
          </View>
        )
      ) : null}

      <View style={s.diffActions}>
        <StudioButton label="保留" variant="secondary" size="sm" icon="check" onPress={onDismiss} />
        <StudioButton
          label="撤销本次改写"
          variant="ghost"
          size="sm"
          icon="rotate-ccw"
          onPress={onUndo}
        />
      </View>
    </StudioCard>
  );
}

const s = StyleSheet.create({
  diffList: {
    gap: 6,
    paddingVertical: SPACE.xs,
  },
  diffRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    backgroundColor: STUDIO_COLORS.bg,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  diffPrefix: {
    ...TYPO.code,
    fontWeight: "800",
    width: 14,
    textAlign: "center",
  },
  diffTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  diffLabel: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  diffDetail: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  diffActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
  },
  mutedText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
});
