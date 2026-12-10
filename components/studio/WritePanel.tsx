import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { LAYOUT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { AiDiffCard } from "./WriteDiffCard";
import { ScriptPreview } from "./WriteScriptPreview";
import { FlowOverview } from "./WriteFlowOverview";
import { PromptCard } from "./WritePromptCard";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import type { BlockLineRange } from "@/lib/autojs/codegen";
import type { DeviceRunResult, Project } from "@/lib/autojs/models";
import { diffProjectBlocks } from "@/lib/studio/block-diff";
import { countProjectBlocks } from "@/lib/studio/block-editor";
import { copyTextToClipboard } from "@/lib/studio/clipboard";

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
  deviceRunResult?: DeviceRunResult | null;
  diagnosticErrorCount?: number;
  diagnosticWarnCount?: number;
  onOpenDiagnose?: () => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
};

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

  const activeDiff = lastAiDiff && lastAiDiff.projectId === project.id ? lastAiDiff : null;

  const diffItems = useMemo(() => {
    if (!activeDiff) return [];
    return diffProjectBlocks(activeDiff.undoSnapshot.previousProject, project);
  }, [activeDiff, project]);

  const handleCopyCode = async () => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      onNotice?.(`已复制代码（${scriptFilename}）。`, "success");
    } else {
      onNotice?.("当前环境不支持直接写入剪贴板，请使用导出弹窗手动复制。", "warn");
    }
  };

  const diffCard = activeDiff ? (
    <AiDiffCard
      diff={activeDiff}
      expanded={diffExpanded}
      items={diffItems}
      onToggle={() => setDiffExpanded((value) => !value)}
      onDismiss={onDismissAiDiff}
      onUndo={onUndoAi}
    />
  ) : null;

  const blocksList = (
    <FlowOverview
      project={project}
      totalBlocks={totalBlocks}
      onOpenBlocks={onOpenBlocks}
      onJumpToBlock={onJumpToBlock}
    />
  );

  const codePreview = (
    <ScriptPreview
      code={code}
      scriptFilename={scriptFilename}
      isWide={isWide}
      diagnosticErrorCount={diagnosticErrorCount}
      diagnosticWarnCount={diagnosticWarnCount}
      canRunOnDevice={canRunOnDevice}
      runningOnDevice={runningOnDevice}
      deviceRunResult={deviceRunResult}
      onOpenDiagnose={onOpenDiagnose}
      onCopyCode={() => void handleCopyCode()}
      onOpenExport={onOpenExport}
      onOpenDevice={onOpenDevice}
      onRunOnDevice={onRunOnDevice}
    />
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
            <StudioButton label="打开项目库" variant="danger" size="sm" onPress={onOpenLibrary} />
          }
        >
          <AppText style={s.mutedText}>{corruptedError}</AppText>
        </StudioCard>
      ) : null}

      {isWide ? (
        <View style={s.wideGrid}>
          <View style={s.wideLeft}>
            <PromptCard
              prompt={prompt}
              onChangePrompt={onChangePrompt}
              rewriting={rewriting}
              canUndoAi={canUndoAi}
              onUndoAi={onUndoAi}
              onRewrite={onRewrite}
            />
            {diffCard}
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
              {blocksList}
            </StudioCard>
          </View>

          <View style={s.wideRight}>
            <StudioCard eyebrow="LIVE SCRIPT" title="实时代码与真机运行" subtitle={project.runtime}>
              {codePreview}
            </StudioCard>
          </View>
        </View>
      ) : (
        <View style={s.narrowStack}>
          <PromptCard
            prompt={prompt}
            onChangePrompt={onChangePrompt}
            rewriting={rewriting}
            canUndoAi={canUndoAi}
            onUndoAi={onUndoAi}
            onRewrite={onRewrite}
          />
          {diffCard}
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
                style={[s.segmentBtn, narrowTab === "blocks" && s.segmentBtnActive]}
              >
                <Feather
                  name="layers"
                  size={14}
                  color={
                    narrowTab === "blocks" ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary
                  }
                />
                <AppText
                  style={[s.segmentText, narrowTab === "blocks" && s.segmentTextActive]}
                  numberOfLines={1}
                >
                  流程积木（{project.root.length}）
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => setNarrowTab("code")}
                accessibilityRole="tab"
                accessibilityState={{ selected: narrowTab === "code" }}
                style={[s.segmentBtn, narrowTab === "code" && s.segmentBtnActive]}
              >
                <Feather
                  name="code"
                  size={14}
                  color={narrowTab === "code" ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
                />
                <AppText
                  style={[s.segmentText, narrowTab === "code" && s.segmentTextActive]}
                  numberOfLines={1}
                >
                  JS 代码（{codeLines.length}）
                </AppText>
              </Pressable>
            </View>

            {narrowTab === "blocks" ? blocksList : codePreview}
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
  mutedText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
});
