import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

const QUICK_PROMPTS = [
  {
    label: "频道签到 + 倒计时",
    prompt: "进入频道签到，识别倒计时并浏览 15 秒，然后关闭弹窗",
  },
  {
    label: "自动关闭弹窗",
    prompt: "等待无障碍服务后，检测“跳过”或“关闭”按钮并点击，最后吐司提示完成",
  },
  {
    label: "循环浏览防死循环",
    prompt: "向上滑动浏览 5 次，每次随机等待 2 到 4 秒，带最大步数保护防止死循环",
  },
] as const;

type PromptCardProps = {
  prompt: string;
  onChangePrompt: (value: string) => void;
  rewriting: boolean;
  canUndoAi: boolean;
  onUndoAi: () => void;
  onRewrite: () => void;
};

export function PromptCard({
  prompt,
  onChangePrompt,
  rewriting,
  canUndoAi,
  onUndoAi,
  onRewrite,
}: PromptCardProps) {
  return (
    <StudioCard
      eyebrow="AI REWRITE"
      title="自然语言编排"
      right={
        <StatusBadge
          label={rewriting ? "改写中…" : "直连本机 AI"}
          tone={rewriting ? "warn" : "neutral"}
          dot={rewriting}
        />
      }
    >
      <View style={s.chipRow}>
        {QUICK_PROMPTS.map((item) => (
          <Pressable
            key={item.label}
            onPress={() => onChangePrompt(item.prompt)}
            accessibilityRole="button"
            style={({ pressed }) => [s.promptChip, pressed && s.promptChipPressed]}
          >
            <Feather name="zap" size={12} color={STUDIO_COLORS.accent} />
            <AppText style={s.promptChipText} numberOfLines={1}>
              {item.label}
            </AppText>
          </Pressable>
        ))}
      </View>

      <AppTextInput
        value={prompt}
        onChangeText={onChangePrompt}
        multiline
        editable={!rewriting}
        placeholder="描述目标 App、触发条件、等待时间与退出条件…"
        placeholderTextColor={STUDIO_COLORS.textMuted}
        style={s.input}
      />

      <View style={s.promptFoot}>
        <AppText style={s.promptNote}>经结构校验后应用，不触发设备执行。</AppText>
        <View style={s.promptActions}>
          {canUndoAi ? (
            <StudioButton
              label="撤销改写"
              variant="secondary"
              size="sm"
              icon="rotate-ccw"
              disabled={rewriting}
              onPress={onUndoAi}
            />
          ) : null}
          <StudioButton
            label={rewriting ? "改写中" : "AI 改写"}
            variant="primary"
            size="sm"
            icon="zap"
            loading={rewriting}
            disabled={!prompt.trim()}
            onPress={onRewrite}
          />
        </View>
      </View>
    </StudioCard>
  );
}

const s = StyleSheet.create({
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  promptChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 32,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  promptChipPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  promptChipText: {
    ...TYPO.caption,
    fontWeight: "600",
    color: STUDIO_COLORS.textSecondary,
  },
  input: {
    minHeight: 88,
    backgroundColor: STUDIO_COLORS.bg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 11,
    color: STUDIO_COLORS.text,
    textAlignVertical: "top",
    ...TYPO.body,
  },
  promptFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  promptNote: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
    flex: 1,
    minWidth: 140,
  },
  promptActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexShrink: 0,
  },
});
