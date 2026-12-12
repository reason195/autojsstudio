import { Feather } from "@expo/vector-icons";
import { memo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { tapStyles as s } from "@/components/studio/tap-record-styles";
import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { STUDIO_COLORS } from "@/constants/studio-theme";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import type { DeviceRunResult, Project } from "@/lib/autojs/models";
import {
  deleteBlockAtPath,
  duplicateBlockAtPath,
  moveBlockAtPath,
} from "@/lib/studio/block-editor";
import { describeBlockHuman, type StudioGuards } from "@/lib/studio/tap-builder";

export type TapStepsPaneProps = {
  project: Project;
  guards: StudioGuards;
  anchorText: string;
  prompt: string;
  rewriting: boolean;
  canUndoAi: boolean;
  lastAiDiff: AiRewriteDiffState | null;
  onDismissAiDiff: () => void;
  onChangeGuards: (next: StudioGuards) => void;
  onChangeProject: (next: Project, notice?: string) => void;
  onChangePrompt: (value: string) => void;
  onRewrite: () => void;
  onUndoAi: () => void;
  deviceRunResult: DeviceRunResult | null;
  onOpenAdvancedBlocks: () => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
  isWide: boolean;
};

const QUICK_AI_PROMPTS = [
  "每一步多等 2 秒防卡顿",
  "在末尾加一步自动关闭弹窗",
  "循环浏览 15 秒并检测 +1京豆",
];

export const TapStepsPane = memo(function TapStepsPane({
  project,
  guards,
  anchorText,
  prompt,
  rewriting,
  canUndoAi,
  lastAiDiff,
  onDismissAiDiff,
  onChangeGuards,
  onChangeProject,
  onChangePrompt,
  onRewrite,
  onUndoAi,
  deviceRunResult,
  onOpenAdvancedBlocks,
  isWide,
}: TapStepsPaneProps) {
  const [aiExpanded, setAiExpanded] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  const handleMoveBlock = (id: string, dir: "up" | "down") => {
    onChangeProject(moveBlockAtPath(project, [], id, dir));
  };

  const handleDuplicateBlock = (id: string) => {
    onChangeProject(duplicateBlockAtPath(project, [], id), "已复制这一步");
  };

  const handleDeleteBlock = (id: string) => {
    if (selectedBlockId === id) setSelectedBlockId(null);
    onChangeProject(deleteBlockAtPath(project, [], id), "已删除步骤（可点顶部撤销）");
  };

  const toggleGuard = (key: keyof StudioGuards) => {
    onChangeGuards({ ...guards, [key]: !guards[key] });
  };

  const activeDiff = lastAiDiff && lastAiDiff.projectId === project.id ? lastAiDiff : null;

  return (
    <View style={[s.pane, isWide && s.rightPane]}>
      {/* Global Anti-Fail Guards */}
      <View style={s.guardBox}>
        <View style={s.guardHead}>
          <View style={s.guardTitleRow}>
            <Feather name="shield" size={13} color={STUDIO_COLORS.cyan} />
            <AppText style={s.guardTitle}>智能防翻车守护</AppText>
          </View>
          {anchorText ? (
            <AppText style={s.anchorHint} numberOfLines={1}>
              锚点：{anchorText}
            </AppText>
          ) : null}
        </View>
        <View style={s.guardChips}>
          <Pressable
            onPress={() => toggleGuard("autoDismissPopups")}
            style={[s.guardChip, guards.autoDismissPopups && s.guardChipOn]}
          >
            <AppText style={[s.guardChipText, guards.autoDismissPopups && s.guardChipTextOn]}>
              {guards.autoDismissPopups ? "✓ " : ""}自动关挽留弹窗
            </AppText>
          </Pressable>
          <Pressable
            onPress={() => toggleGuard("pauseOnCaptcha")}
            style={[s.guardChip, guards.pauseOnCaptcha && s.guardChipOn]}
          >
            <AppText style={[s.guardChipText, guards.pauseOnCaptcha && s.guardChipTextOn]}>
              {guards.pauseOnCaptcha ? "✓ " : ""}遇安全验证暂停
            </AppText>
          </Pressable>
          <Pressable
            onPress={() => toggleGuard("ratioCoords")}
            style={[s.guardChip, guards.ratioCoords && s.guardChipCyan]}
          >
            <AppText style={[s.guardChipText, guards.ratioCoords && s.guardChipTextCyan]}>
              {guards.ratioCoords ? "✓ " : ""}比例坐标+防假点击
            </AppText>
          </Pressable>
        </View>
      </View>

      {/* Collapsible AI Command Bar */}
      <View style={[s.aiBar, aiExpanded && s.aiBarExpanded]}>
        {!aiExpanded ? (
          <Pressable onPress={() => setAiExpanded(true)} style={s.aiBarCollapsed}>
            <View style={s.aiBarCollapsedLeft}>
              <Feather name="zap" size={14} color={STUDIO_COLORS.accent} />
              <AppText style={s.aiPlaceholder} numberOfLines={1}>
                用大白话让 AI 帮你改流程或补步骤…
              </AppText>
            </View>
            <View style={s.aiPill}>
              <AppText style={s.aiPillText}>AI 帮我改</AppText>
            </View>
          </Pressable>
        ) : (
          <View style={s.aiExpandedBody}>
            <View style={s.aiExpandedHead}>
              <AppText style={s.aiExpandedTitle}>用大白话改流程</AppText>
              <Pressable onPress={() => setAiExpanded(false)}>
                <AppText style={s.aiCollapseText}>收起</AppText>
              </Pressable>
            </View>
            <View style={s.aiQuickRow}>
              {QUICK_AI_PROMPTS.map((q) => (
                <Pressable key={q} onPress={() => onChangePrompt(q)} style={s.aiQuickChip}>
                  <AppText style={s.aiQuickChipText}>{q}</AppText>
                </Pressable>
              ))}
            </View>
            <AppTextInput
              value={prompt}
              onChangeText={onChangePrompt}
              multiline
              editable={!rewriting}
              placeholder="例如：在点击签到后增加 3 秒等待，最后关闭弹窗…"
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.aiInput}
            />
            <View style={s.aiFooter}>
              {canUndoAi ? (
                <StudioButton
                  label="撤销改写"
                  variant="ghost"
                  size="sm"
                  icon="rotate-ccw"
                  onPress={onUndoAi}
                />
              ) : (
                <AppText style={s.aiFootHint}>只改步骤，不直接操作手机</AppText>
              )}
              <StudioButton
                label={rewriting ? "改写中…" : "立即应用"}
                variant="primary"
                size="sm"
                icon="zap"
                loading={rewriting}
                disabled={!prompt.trim()}
                onPress={onRewrite}
              />
            </View>
          </View>
        )}
      </View>

      {activeDiff ? (
        <View style={s.diffToast}>
          <AppText style={s.diffToastText} numberOfLines={1}>
            AI 已更新流程步骤
          </AppText>
          <View style={s.diffToastActions}>
            <Pressable onPress={onUndoAi}>
              <AppText style={s.diffUndoText}>撤销</AppText>
            </Pressable>
            <Pressable onPress={onDismissAiDiff}>
              <Feather name="x" size={14} color={STUDIO_COLORS.textSecondary} />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Steps Header */}
      <View style={s.stepsHeader}>
        <AppText style={s.stepsHeaderTitle}>已生成的步骤（{project.root.length} 步）</AppText>
        <Pressable onPress={onOpenAdvancedBlocks} style={s.advLink}>
          <AppText style={s.advLinkText}>专业积木视图</AppText>
          <Feather name="chevron-right" size={13} color={STUDIO_COLORS.textMuted} />
        </Pressable>
      </View>

      {/* Plain-language Steps List */}
      <ScrollView
        style={s.stepsScroll}
        contentContainerStyle={s.stepsList}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
      >
        {project.root.length === 0 ? (
          <View style={s.emptySteps}>
            <AppText style={s.emptyStepsText}>
              还没有步骤，在左侧点一下手机布局框就能自动生成。
            </AppText>
          </View>
        ) : (
          project.root.map((block, idx) => {
            const info = describeBlockHuman(block);
            const selected = selectedBlockId === block.id;
            const badgeColor =
              info.tone === "warn"
                ? STUDIO_COLORS.warn
                : info.tone === "cyan"
                  ? STUDIO_COLORS.cyan
                  : STUDIO_COLORS.accent;

            return (
              <View key={block.id} style={[s.stepCard, selected && s.stepCardSelected]}>
                <Pressable
                  onPress={() => setSelectedBlockId(selected ? null : block.id)}
                  style={s.stepRow}
                >
                  <View style={[s.stepIndex, { borderColor: badgeColor }]}>
                    <AppText style={[s.stepIndexText, { color: badgeColor }]}>{idx + 1}</AppText>
                  </View>
                  <View style={s.stepTextWrap}>
                    <AppText style={s.stepTitle} numberOfLines={1}>
                      {info.title}
                    </AppText>
                    <AppText style={s.stepSub} numberOfLines={1}>
                      {info.subtitle}
                    </AppText>
                  </View>
                  <View style={s.stepTag}>
                    <AppText style={[s.stepTagText, { color: badgeColor }]}>{info.tag}</AppText>
                  </View>
                </Pressable>

                {selected ? (
                  <View style={s.stepActions}>
                    <View style={s.stepActionsLeft}>
                      <StudioButton
                        label="上移"
                        variant="ghost"
                        size="sm"
                        icon="arrow-up"
                        disabled={idx === 0}
                        onPress={() => handleMoveBlock(block.id, "up")}
                      />
                      <StudioButton
                        label="下移"
                        variant="ghost"
                        size="sm"
                        icon="arrow-down"
                        disabled={idx === project.root.length - 1}
                        onPress={() => handleMoveBlock(block.id, "down")}
                      />
                      <StudioButton
                        label="复制"
                        variant="ghost"
                        size="sm"
                        icon="copy"
                        onPress={() => handleDuplicateBlock(block.id)}
                      />
                    </View>
                    <StudioButton
                      label="删除"
                      variant="danger"
                      size="sm"
                      icon="trash-2"
                      onPress={() => handleDeleteBlock(block.id)}
                    />
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>

      {deviceRunResult ? (
        <View
          style={[
            s.runBanner,
            { borderLeftColor: deviceRunResult.ok ? STUDIO_COLORS.accent : STUDIO_COLORS.danger },
          ]}
        >
          <AppText
            style={[
              s.runBannerTitle,
              { color: deviceRunResult.ok ? STUDIO_COLORS.accent : STUDIO_COLORS.danger },
            ]}
          >
            {deviceRunResult.ok ? "试跑完成" : "试跑出错"}
            {deviceRunResult.elapsedMs ? ` · ${deviceRunResult.elapsedMs}ms` : ""}
          </AppText>
          <AppText style={s.runBannerText} numberOfLines={2}>
            {deviceRunResult.text}
          </AppText>
        </View>
      ) : null}
    </View>
  );
});
