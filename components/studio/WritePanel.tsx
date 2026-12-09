import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import {
  LAYOUT,
  MONO_FONT,
  RADIUS,
  SPACE,
  STUDIO_COLORS,
  TYPO,
  getBlockCategoryColor,
} from "@/constants/studio-theme";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import type { BlockLineRange } from "@/lib/autojs/codegen";
import type { Block, Project } from "@/lib/autojs/models";
import { countProjectBlocks, describeBlock, getBlockMetadata } from "@/lib/studio/block-editor";
import { copyTextToClipboard } from "@/lib/studio/clipboard";

export type WriteDeviceRunResult = {
  ok: boolean;
  text: string;
  elapsedMs?: number;
};

export type WritePanelProps = {
  project: Project;
  code: string;
  scriptFilename: string;
  blockRanges?: Record<string, BlockLineRange>;
  prompt: string;
  onChangePrompt: (value: string) => void;
  rewriting: boolean;
  onRewrite: () => void;
  canUndoAi: boolean;
  onUndoAi: () => void;
  lastAiDiff: AiRewriteDiffState | null;
  onDismissAiDiff: () => void;
  corruptedError?: string | null;
  onOpenLibrary: () => void;
  onOpenBlocks: () => void;
  onJumpToBlock: (blockId: string) => void;
  onOpenExport: () => void;
  onOpenDevice: () => void;
  canRunOnDevice?: boolean;
  runningOnDevice?: boolean;
  onRunOnDevice?: () => void;
  deviceRunResult?: WriteDeviceRunResult | null;
  diagnosticErrorCount?: number;
  diagnosticWarnCount?: number;
  onOpenDiagnose?: () => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
};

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

type DiffChangeItem = {
  kind: "added" | "modified" | "removed";
  label: string;
  detail: string;
};

function flattenBlocks(blocks: Block[]): Block[] {
  const list: Block[] = [];
  for (const block of blocks) {
    list.push(block);
    if (block.body?.length) list.push(...flattenBlocks(block.body));
    if (block.else?.length) list.push(...flattenBlocks(block.else));
    if (block.catch?.length) list.push(...flattenBlocks(block.catch));
  }
  return list;
}

function buildBlockDiffItems(before: Project, after: Project): DiffChangeItem[] {
  const beforeFlat = flattenBlocks(before.root);
  const afterFlat = flattenBlocks(after.root);
  const beforeMap = new Map(beforeFlat.map((b) => [b.id, b]));
  const afterMap = new Map(afterFlat.map((b) => [b.id, b]));
  const items: DiffChangeItem[] = [];

  for (const block of afterFlat) {
    const prev = beforeMap.get(block.id);
    const info = describeBlock(block);
    if (!prev) {
      items.push({ kind: "added", label: info.title, detail: info.detail });
    } else if (
      prev.type !== block.type ||
      JSON.stringify(prev.params ?? {}) !== JSON.stringify(block.params ?? {})
    ) {
      items.push({ kind: "modified", label: info.title, detail: info.detail });
    }
  }
  for (const block of beforeFlat) {
    if (!afterMap.has(block.id)) {
      const info = describeBlock(block);
      items.push({ kind: "removed", label: info.title, detail: info.detail });
    }
  }
  return items;
}

export function WritePanel({
  project,
  code,
  scriptFilename,
  prompt,
  onChangePrompt,
  rewriting,
  onRewrite,
  canUndoAi,
  onUndoAi,
  lastAiDiff,
  onDismissAiDiff,
  corruptedError,
  onOpenLibrary,
  onOpenBlocks,
  onJumpToBlock,
  onOpenExport,
  onOpenDevice,
  canRunOnDevice = false,
  runningOnDevice = false,
  onRunOnDevice,
  deviceRunResult = null,
  diagnosticErrorCount = 0,
  diagnosticWarnCount = 0,
  onOpenDiagnose,
  onNotice,
}: WritePanelProps) {
  const { width } = useWindowDimensions();
  const isWide = width >= LAYOUT.wideBreakpoint;
  const [narrowTab, setNarrowTab] = useState<"blocks" | "code">("blocks");
  const [diffExpanded, setDiffExpanded] = useState(true);

  const totalBlocks = useMemo(() => countProjectBlocks(project), [project]);
  const codeLines = useMemo(() => code.split("\n"), [code]);

  const activeDiff =
    lastAiDiff && lastAiDiff.projectId === project.id ? lastAiDiff : null;

  const diffItems = useMemo(() => {
    if (!activeDiff) return [];
    return buildBlockDiffItems(activeDiff.undoSnapshot.previousProject, project);
  }, [activeDiff, project]);

  const handleCopyCode = async () => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      onNotice?.(`已复制代码（${scriptFilename}）。`, "success");
    } else {
      onNotice?.("当前环境不支持直接写入剪贴板，请使用导出弹窗手动复制。", "warn");
    }
  };

  const renderPromptCard = () => (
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
        <AppText style={s.promptNote}>
          经结构校验后应用，不触发设备执行。
        </AppText>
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

  const renderDiffCard = () => {
    if (!activeDiff) return null;
    const delta =
      activeDiff.diff.afterTotalCount - activeDiff.diff.beforeTotalCount;
    const deltaLabel =
      delta > 0 ? `+${delta} 块` : delta < 0 ? `${delta} 块` : "块数不变";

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
            onPress={() => setDiffExpanded((v) => !v)}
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
                const prefix =
                  item.kind === "added" ? "+" : item.kind === "modified" ? "~" : "-";
                return (
                  <View key={`${item.kind}-${idx}`} style={s.diffRow}>
                    <AppText style={[s.diffPrefix, { color: badgeColor }]}>
                      {prefix}
                    </AppText>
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
                <AppText style={s.mutedText}>
                  另有 {diffItems.length - 8} 项变更…
                </AppText>
              ) : null}
            </View>
          )
        ) : null}

        <View style={s.diffActions}>
          <StudioButton
            label="保留"
            variant="secondary"
            size="sm"
            icon="check"
            onPress={onDismissAiDiff}
          />
          <StudioButton
            label="撤销本次改写"
            variant="ghost"
            size="sm"
            icon="rotate-ccw"
            onPress={onUndoAi}
          />
        </View>
      </StudioCard>
    );
  };

  const renderBlocksList = () => (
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
                <View
                  style={[
                    s.blockIndex,
                    { backgroundColor: cat.bg, borderColor: cat.border },
                  ]}
                >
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
                      <AppText style={[s.readonlyTag, { color: cat.color }]}>
                        只读
                      </AppText>
                    ) : null}
                  </View>
                  <AppText style={s.blockDetail} numberOfLines={1}>
                    {info.detail}
                  </AppText>
                </View>
                <Feather
                  name="chevron-right"
                  size={16}
                  color={STUDIO_COLORS.textMuted}
                />
              </Pressable>
            );
          })}
          <View style={s.blocksFoot}>
            <AppText style={s.mutedText}>
              点击任意积木直达参数编辑与代码高亮
            </AppText>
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

  const renderCodePreview = () => (
    <View style={s.codeSection}>
      <View style={s.codeTopBar}>
        <View style={s.codeFileMeta}>
          <View style={s.codeDot} />
          <AppText style={s.codeFilename} numberOfLines={1}>
            {scriptFilename}
          </AppText>
          <AppText style={s.codeLineMeta}>{codeLines.length} 行</AppText>
        </View>
        <View style={s.codeTopActions}>
          {diagnosticErrorCount > 0 || diagnosticWarnCount > 0 ? (
            <StatusBadge
              label={
                diagnosticErrorCount > 0
                  ? `${diagnosticErrorCount} 错误`
                  : `${diagnosticWarnCount} 警告`
              }
              tone={diagnosticErrorCount > 0 ? "error" : "warn"}
              onPress={onOpenDiagnose}
            />
          ) : null}
          <StudioButton
            variant="ghost"
            size="sm"
            icon="copy"
            accessibilityLabel="复制代码"
            onPress={() => void handleCopyCode()}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="share-2"
            accessibilityLabel="导出与分享脚本"
            onPress={onOpenExport}
          />
        </View>
      </View>

      <View style={s.codeFrame}>
        <ScrollView
          style={[s.codeScroll, isWide && s.codeScrollWide]}
          contentContainerStyle={s.codeScrollContent}
          nestedScrollEnabled
        >
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
          >
            <View style={s.codeGrid}>
              <View style={s.gutter}>
                {codeLines.map((_line, index) => (
                  <AppText key={`ln-${index}`} style={s.lineNumber}>
                    {index + 1}
                  </AppText>
                ))}
              </View>
              <AppText selectable style={s.codeText}>
                {code}
              </AppText>
            </View>
          </ScrollView>
        </ScrollView>
      </View>

      <View style={s.runBar}>
        {canRunOnDevice && onRunOnDevice ? (
          <>
            <View style={s.runMeta}>
              {diagnosticErrorCount > 0 ? (
                <StatusBadge
                  label={`含 ${diagnosticErrorCount} 项诊断错误`}
                  tone="warn"
                  icon="alert-triangle"
                  onPress={onOpenDiagnose}
                />
              ) : (
                <StatusBadge label="MCP 就绪" tone="online" dot />
              )}
            </View>
            <StudioButton
              label={runningOnDevice ? "运行中…" : "在设备运行"}
              variant="primary"
              size="sm"
              icon="play"
              loading={runningOnDevice}
              onPress={onRunOnDevice}
            />
          </>
        ) : (
          <>
            <StatusBadge label="未连接可执行设备" tone="offline" dot />
            <StudioButton
              label="连接设备"
              variant="secondary"
              size="sm"
              icon="smartphone"
              onPress={onOpenDevice}
            />
          </>
        )}
      </View>

      {deviceRunResult ? (
        <View
          style={[
            s.runResultBox,
            {
              borderLeftColor: deviceRunResult.ok
                ? STUDIO_COLORS.accent
                : STUDIO_COLORS.danger,
            },
          ]}
        >
          <View style={s.runResultHead}>
            <AppText
              style={[
                s.runResultTitle,
                {
                  color: deviceRunResult.ok
                    ? STUDIO_COLORS.accent
                    : STUDIO_COLORS.danger,
                },
              ]}
            >
              {deviceRunResult.ok ? "设备执行返回" : "设备执行失败"}
            </AppText>
            {typeof deviceRunResult.elapsedMs === "number" ? (
              <AppText style={s.codeLineMeta}>{deviceRunResult.elapsedMs} ms</AppText>
            ) : null}
          </View>
          <ScrollView style={s.runResultScroll} nestedScrollEnabled>
            <AppText selectable style={s.runResultText}>
              {deviceRunResult.text}
            </AppText>
          </ScrollView>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={s.root}>
      {corruptedError ? (
        <StudioCard
          tone="danger"
          eyebrow="STORAGE RECOVERY"
          title="检测到本地项目存储异常（未自动覆盖）"
          subtitle="打开项目库以从上次有效备份恢复或手动重置。"
          right={
            <StudioButton
              label="打开项目库"
              variant="danger"
              size="sm"
              onPress={onOpenLibrary}
            />
          }
        >
          <AppText style={s.mutedText}>{corruptedError}</AppText>
        </StudioCard>
      ) : null}

      {isWide ? (
        <View style={s.wideGrid}>
          <View style={s.wideLeft}>
            {renderPromptCard()}
            {renderDiffCard()}
            <StudioCard
              eyebrow="FLOW OVERVIEW"
              title={project.name}
              subtitle={`${project.root.length} 顶层块 · 共 ${totalBlocks} 块 · AutoJs6 ${project.targetVersion}`}
              right={
                <StudioButton
                  label="切换项目"
                  variant="ghost"
                  size="sm"
                  icon="folder"
                  onPress={onOpenLibrary}
                />
              }
            >
              {renderBlocksList()}
            </StudioCard>
          </View>

          <View style={s.wideRight}>
            <StudioCard
              eyebrow="LIVE SCRIPT"
              title="实时代码与真机运行"
              subtitle={project.runtime}
            >
              {renderCodePreview()}
            </StudioCard>
          </View>
        </View>
      ) : (
        <View style={s.narrowStack}>
          {renderPromptCard()}
          {renderDiffCard()}
          <StudioCard
            eyebrow="WORKSPACE"
            title={project.name}
            subtitle={`${project.runtime} · AutoJs6 ${project.targetVersion}`}
            right={
              <StudioButton
                label="项目库"
                variant="ghost"
                size="sm"
                icon="folder"
                onPress={onOpenLibrary}
              />
            }
          >
            <View style={s.segmented}>
              <Pressable
                onPress={() => setNarrowTab("blocks")}
                accessibilityRole="tab"
                accessibilityState={{ selected: narrowTab === "blocks" }}
                style={[
                  s.segmentBtn,
                  narrowTab === "blocks" && s.segmentBtnActive,
                ]}
              >
                <Feather
                  name="layers"
                  size={14}
                  color={
                    narrowTab === "blocks"
                      ? STUDIO_COLORS.accent
                      : STUDIO_COLORS.textSecondary
                  }
                />
                <AppText
                  style={[
                    s.segmentText,
                    narrowTab === "blocks" && s.segmentTextActive,
                  ]}
                  numberOfLines={1}
                >
                  流程积木（{project.root.length}）
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => setNarrowTab("code")}
                accessibilityRole="tab"
                accessibilityState={{ selected: narrowTab === "code" }}
                style={[
                  s.segmentBtn,
                  narrowTab === "code" && s.segmentBtnActive,
                ]}
              >
                <Feather
                  name="code"
                  size={14}
                  color={
                    narrowTab === "code"
                      ? STUDIO_COLORS.accent
                      : STUDIO_COLORS.textSecondary
                  }
                />
                <AppText
                  style={[
                    s.segmentText,
                    narrowTab === "code" && s.segmentTextActive,
                  ]}
                  numberOfLines={1}
                >
                  JS 代码（{codeLines.length}）
                </AppText>
              </Pressable>
            </View>

            {narrowTab === "blocks" ? renderBlocksList() : renderCodePreview()}
          </StudioCard>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    gap: SPACE.md,
  },
  wideGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.lg,
  },
  wideLeft: {
    flex: 1.05,
    minWidth: 0,
    gap: SPACE.md,
  },
  wideRight: {
    flex: 0.95,
    minWidth: 0,
    gap: SPACE.md,
  },
  narrowStack: {
    gap: SPACE.md,
  },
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
  segmented: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.bg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 38,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: "transparent",
  },
  segmentBtnActive: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  segmentText: {
    ...TYPO.label,
    color: STUDIO_COLORS.textSecondary,
  },
  segmentTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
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
  codeSection: {
    gap: SPACE.sm,
  },
  codeTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  codeFileMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flex: 1,
    minWidth: 140,
  },
  codeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: STUDIO_COLORS.accent,
  },
  codeFilename: {
    ...TYPO.label,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.text,
    flexShrink: 1,
  },
  codeLineMeta: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
  codeTopActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  codeFrame: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    overflow: "hidden",
  },
  codeScroll: {
    maxHeight: 340,
  },
  codeScrollWide: {
    maxHeight: 520,
  },
  codeScrollContent: {
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.sm,
  },
  codeGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.md,
  },
  gutter: {
    minWidth: 28,
    alignItems: "flex-end",
    paddingRight: SPACE.sm,
    borderRightWidth: 1,
    borderRightColor: STUDIO_COLORS.border,
  },
  lineNumber: {
    ...TYPO.code,
    color: STUDIO_COLORS.textMuted,
    textAlign: "right",
  },
  codeText: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
    paddingRight: SPACE.md,
  },
  runBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
  },
  runMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexShrink: 1,
  },
  runResultBox: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderLeftWidth: 3,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: 6,
  },
  runResultHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  runResultTitle: {
    ...TYPO.label,
    fontWeight: "700",
  },
  runResultScroll: {
    maxHeight: 140,
  },
  runResultText: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
  },
  mutedText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
});
