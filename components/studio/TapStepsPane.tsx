import { Feather } from "@expo/vector-icons";
import { memo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { tapStyles as s } from "@/components/studio/tap-record-styles";
import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import { generateCode } from "@/lib/autojs/codegen";
import type { Block, DeviceRunResult, Project } from "@/lib/autojs/models";
import { buildScriptRunArguments, findRunnableScriptTool } from "@/lib/mcp/client";
import { saveScriptToDevice } from "@/lib/mcp/device-actions";
import { parseToolResultText } from "@/lib/mcp/device-info";
import type { McpSession } from "@/lib/mcp/session";
import { isRecord } from "@/lib/shared/guards";
import {
  deleteBlockAtPath,
  duplicateBlockAtPath,
  moveBlockAtPath,
  updateBlockParamsAtPath,
} from "@/lib/studio/block-editor";
import { getScriptFilename } from "@/lib/studio/export-script";
import { cloneProject } from "@/lib/studio/project-store";
import {
  describeBlockHuman,
  wrapScriptWithGuards,
  type OnMissingPolicy,
  type StudioGuards,
} from "@/lib/studio/tap-builder";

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
  onCancelRewrite?: () => void;
  onUndoAi: () => void;
  deviceRunResult: DeviceRunResult | null;
  onOpenAdvancedBlocks: () => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
  isWide: boolean;
  session?: McpSession | null;
  code?: string;
  onRunSingleBlock?: (block: Block) => void | Promise<void>;
  onSaveToDevice?: () => void | Promise<void>;
  savingToDevice?: boolean;
};

export type InlineBlockFields = {
  waitSec?: number;
  waitLabel?: string;
  targetText?: string;
  targetLabel?: string;
  inputText?: string;
  onMissing?: OnMissingPolicy;
};

export type InlineBlockPatch = {
  waitSec?: number;
  targetText?: string;
  inputText?: string;
  onMissing?: OnMissingPolicy;
};

const QUICK_AI_PROMPTS = [
  "每一步多等 2 秒防卡顿",
  "在末尾加一步自动关闭弹窗",
  "循环浏览 15 秒，看到「已完成」就停",
];

const MISSING_POLICIES: { key: OnMissingPolicy; label: string }[] = [
  { key: "skip", label: "跳过" },
  { key: "retry", label: "重试" },
  { key: "pause", label: "暂停" },
];

function parseQuotedArg(raw: string): string {
  try {
    return JSON.parse(raw) as string;
  } catch {
    return raw.slice(1, -1);
  }
}

export function extractInlineBlockFields(block: Block): InlineBlockFields {
  const p = block.params ?? {};
  switch (block.type) {
    case "sleep":
      return {
        waitSec: Math.max(0, Math.round(Number(p.ms ?? 1000) / 1000)),
        waitLabel: "等待秒数",
      };
    case "clickSelector":
    case "waitForElement":
      return {
        waitSec: Math.max(
          0,
          Math.round(Number(p.timeout ?? (block.type === "waitForElement" ? 5000 : 3000)) / 1000),
        ),
        waitLabel: "查找超时",
        targetText: String(p.text ?? p.desc ?? p.id ?? ""),
        targetLabel:
          p.text !== undefined || (!p.desc && !p.id) ? "目标文本" : p.desc ? "控件描述" : "控件 ID",
      };
    case "inputText":
      return {
        waitSec: Math.max(0, Math.round(Number(p.timeout ?? 3000) / 1000)),
        waitLabel: "查找超时",
        inputText: String(p.value ?? p.text ?? ""),
      };
    case "launchApp":
      return {
        targetText: String(p.packageName || p.appName || ""),
        targetLabel: p.packageName || !p.appName ? "应用包名" : "应用名称",
      };
    case "toast":
    case "log":
      return {
        targetText: String(p.message ?? ""),
        targetLabel: block.type === "toast" ? "提示内容" : "日志内容",
      };
    case "rawJs": {
      const code = typeof p.code === "string" ? p.code : "";
      const firstLine = code.split("\n")[0]?.trim() ?? "";

      if (firstLine.startsWith("// [TAP:browse]")) {
        const m = code.match(/Date\.now\(\)\s*\+\s*(\d+)/);
        return {
          waitSec: m ? Math.max(3, Math.round(Number(m[1]) / 1000)) : 15,
          waitLabel: "慢滑时长",
        };
      }

      if (firstLine.startsWith("// [TAP:crossReturn]")) {
        const m = code.match(/__waitAndReturn\((\d+),/);
        return {
          waitSec: m ? Math.max(0, Number(m[1])) : 10,
          waitLabel: "停留秒数",
        };
      }

      if (firstLine.startsWith("// [TAP:ocrClick]")) {
        const imgMatch = code.match(/__smartTapImage\(("(?:\\.|[^"\\])*")/);
        const sleepMatch = code.match(/sleep\((\d+)\);/);
        return {
          waitSec: sleepMatch ? Math.max(0, Math.round(Number(sleepMatch[1]) / 1000)) : 0,
          waitLabel: "执行后停",
          targetText: imgMatch ? parseQuotedArg(imgMatch[1]) : "",
          targetLabel: "找字文本",
        };
      }

      if (firstLine.startsWith("// [TAP:safeBack]")) {
        const anchorMatch = code.match(/__safeBackToAnchor\(\d+,\s*("(?:\\.|[^"\\])*")\)/);
        const sleepMatch = code.match(/sleep\((\d+)\);/);
        return {
          waitSec: sleepMatch ? Math.max(0, Math.round(Number(sleepMatch[1]) / 1000)) : 0,
          waitLabel: "执行后停",
          targetText: anchorMatch ? parseQuotedArg(anchorMatch[1]) : "",
          targetLabel: "锚点文本",
        };
      }

      if (firstLine.startsWith("// [TAP:click]")) {
        const sleepMatch = code.match(/\bsleep\((\d+)\);/);
        const isPause = /toastLog\([\s\S]*sleep\(8000\)/.test(code);
        const findMatch = code.match(/findOne\((\d+)\)/);
        const onMissing: OnMissingPolicy = isPause
          ? "pause"
          : findMatch && Number(findMatch[1]) >= 5000
            ? "retry"
            : "skip";
        const waitMs =
          isPause && !/\n\s*__clickByBounds\(__el\);\n\s*sleep\((\d+)\)/.test(code)
            ? 0
            : sleepMatch && !(isPause && Number(sleepMatch[1]) === 8000)
              ? Number(sleepMatch[1])
              : 0;
        const clickSleepMatch = code.match(/__clickByBounds\(__el\);\s*\n\s*sleep\((\d+)\)/);
        const resolvedWaitMs = clickSleepMatch ? Number(clickSleepMatch[1]) : waitMs;

        const selMatch = code.match(/(?:text|textContains|desc)\(("(?:\\.|[^"\\])*")\)/);
        const titleMatch = firstLine.match(/点击「([^」]+)」/);
        return {
          waitSec: Math.max(0, Math.round(resolvedWaitMs / 1000)),
          waitLabel: "执行后停",
          targetText: selMatch ? parseQuotedArg(selMatch[1]) : (titleMatch?.[1] ?? ""),
          targetLabel: "目标文本",
          onMissing,
        };
      }
      return {};
    }
    default:
      return {};
  }
}

export function applyInlineBlockEdit(
  project: Project,
  block: Block,
  patch: InlineBlockPatch,
): Project {
  const p = block.params ?? {};

  if (block.type === "sleep") {
    const ms = Math.max(0, Math.round((patch.waitSec ?? Number(p.ms ?? 1000) / 1000) * 1000));
    return updateBlockParamsAtPath(project, [], block.id, { ...p, ms });
  }

  if (block.type === "clickSelector" || block.type === "waitForElement") {
    const nextParams: Record<string, string | number | boolean | undefined> = { ...p };
    if (patch.waitSec !== undefined) {
      nextParams.timeout = Math.max(0, Math.round(patch.waitSec * 1000));
    }
    if (patch.targetText !== undefined) {
      if (p.text !== undefined || (!p.desc && !p.id)) {
        nextParams.text = patch.targetText;
      } else if (p.desc !== undefined) {
        nextParams.desc = patch.targetText;
      } else {
        nextParams.id = patch.targetText;
      }
    }
    return updateBlockParamsAtPath(project, [], block.id, nextParams);
  }

  if (block.type === "inputText") {
    const nextParams: Record<string, string | number | boolean | undefined> = { ...p };
    if (patch.waitSec !== undefined) {
      nextParams.timeout = Math.max(0, Math.round(patch.waitSec * 1000));
    }
    if (patch.inputText !== undefined) {
      if (p.value !== undefined) {
        nextParams.value = patch.inputText;
      } else {
        nextParams.text = patch.inputText;
      }
    }
    return updateBlockParamsAtPath(project, [], block.id, nextParams);
  }

  if (block.type === "launchApp") {
    const nextParams: Record<string, string | number | boolean | undefined> = { ...p };
    if (patch.targetText !== undefined) {
      if (p.packageName || !p.appName) {
        nextParams.packageName = patch.targetText;
      } else {
        nextParams.appName = patch.targetText;
      }
    }
    return updateBlockParamsAtPath(project, [], block.id, nextParams);
  }

  if (block.type === "toast" || block.type === "log") {
    const nextParams: Record<string, string | number | boolean | undefined> = { ...p };
    if (patch.targetText !== undefined) {
      nextParams.message = patch.targetText;
    }
    return updateBlockParamsAtPath(project, [], block.id, nextParams);
  }

  if (block.type === "rawJs") {
    let code = typeof p.code === "string" ? p.code : "";
    const firstLine = code.split("\n")[0]?.trim() ?? "";

    if (firstLine.startsWith("// [TAP:browse]") && patch.waitSec !== undefined) {
      const sec = Math.max(3, Math.round(patch.waitSec));
      code = code
        .replace(/(\/\/ \[TAP:browse\]\s*安全区慢滑\s*)\d+(\s*秒)/, `$1${sec}$2`)
        .replace(/(Date\.now\(\)\s*\+\s*)\d+/, `$1${sec * 1000}`);
    } else if (firstLine.startsWith("// [TAP:crossReturn]") && patch.waitSec !== undefined) {
      const sec = Math.max(0, Math.round(patch.waitSec));
      code = code
        .replace(/(\/\/ \[TAP:crossReturn\]\s*跨 App 停留\s*)\d+(\s*秒)/, `$1${sec}$2`)
        .replace(/(__waitAndReturn\()\d+/, `$1${sec}`);
    } else if (firstLine.startsWith("// [TAP:ocrClick]")) {
      if (patch.targetText !== undefined) {
        code = code
          .replace(
            /(__smartTapImage\()("(?:\\.|[^"\\])*")/,
            `$1${JSON.stringify(patch.targetText)}`,
          )
          .replace(
            /(\/\/ \[TAP:ocrClick\]\s*找字点击「)[^」]*(」)/,
            `$1${patch.targetText || "区域"}$2`,
          );
      }
      if (patch.waitSec !== undefined) {
        const ms = Math.max(0, Math.round(patch.waitSec * 1000));
        if (/sleep\(\d+\);/.test(code)) {
          code =
            ms > 0
              ? code.replace(/sleep\(\d+\);/, `sleep(${ms});`)
              : code.replace(/\nsleep\(\d+\);/, "");
        } else if (ms > 0) {
          code = `${code}\nsleep(${ms});`;
        }
      }
    } else if (firstLine.startsWith("// [TAP:safeBack]")) {
      if (patch.targetText !== undefined) {
        code = code.replace(
          /(__safeBackToAnchor\(\d+,\s*)("(?:\\.|[^"\\])*")(\))/,
          `$1${JSON.stringify(patch.targetText)}$3`,
        );
      }
      if (patch.waitSec !== undefined) {
        const ms = Math.max(0, Math.round(patch.waitSec * 1000));
        if (/sleep\(\d+\);/.test(code)) {
          code =
            ms > 0
              ? code.replace(/sleep\(\d+\);/, `sleep(${ms});`)
              : code.replace(/\nsleep\(\d+\);/, "");
        } else if (ms > 0) {
          code = `${code}\nsleep(${ms});`;
        }
      }
    } else if (firstLine.startsWith("// [TAP:click]")) {
      if (patch.targetText !== undefined) {
        const safeText = patch.targetText;
        code = code.replace(/(\/\/ \[TAP:click\][^\n]*「)[^」]*(」)/, `$1${safeText || "控件"}$2`);
        if (/(?:text|textContains|desc)\("(?:\\.|[^"\\])*"\)/.test(code)) {
          code = code.replace(
            /(text|textContains|desc)\("(?:\\.|[^"\\])*"\)/,
            `$1(${JSON.stringify(safeText)})`,
          );
        }
      }
      if (patch.onMissing !== undefined) {
        const timeoutMs = patch.onMissing === "retry" ? 6000 : 3000;
        let replacedPrimary = false;
        code = code.replace(/\.findOne\(\d+\)/g, (match) => {
          if (!replacedPrimary) {
            replacedPrimary = true;
            return `.findOne(${timeoutMs})`;
          }
          return match;
        });
        const label = code.match(/\/\/ \[TAP:click\][^\n]*「([^」]+)」/)?.[1] ?? "控件";
        const nextMissingLine =
          patch.onMissing === "pause"
            ? `    toastLog(${JSON.stringify(`未找到「${label}」，请手动处理后继续`)}); sleep(8000);`
            : `    // 未找到时跳过继续`;
        code = code.replace(/(\} else \{\n)[^\n]*(\n\s*\})/, `$1${nextMissingLine}$2`);
      }
      if (patch.waitSec !== undefined) {
        const ms = Math.max(0, Math.round(patch.waitSec * 1000));
        if (/__clickByBounds\(__el\);/.test(code)) {
          if (/__clickByBounds\(__el\);\n\s*sleep\(\d+\);/.test(code)) {
            code =
              ms > 0
                ? code.replace(/(__clickByBounds\(__el\);\n\s*)sleep\(\d+\);/, `$1sleep(${ms});`)
                : code.replace(/(__clickByBounds\(__el\);)\n\s*sleep\(\d+\);/, "$1");
          } else if (ms > 0) {
            code = code.replace(/(__clickByBounds\(__el\);)/, `$1\n    sleep(${ms});`);
          }
        } else if (/click\(__rx\(/.test(code)) {
          if (/sleep\(\d+\);/.test(code)) {
            code =
              ms > 0
                ? code.replace(/sleep\(\d+\);/, `sleep(${ms});`)
                : code.replace(/\nsleep\(\d+\);/, "");
          } else if (ms > 0) {
            code = `${code}\nsleep(${ms});`;
          }
        }
      }
    }

    const next = cloneProject(project);
    next.root = next.root.map((item) =>
      item.id === block.id ? { ...item, params: { ...item.params, code } } : item,
    );
    return next;
  }

  return project;
}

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
  onCancelRewrite,
  onUndoAi,
  deviceRunResult,
  onOpenAdvancedBlocks,
  onNotice,
  isWide,
  session,
  code,
  onRunSingleBlock,
  onSaveToDevice,
  savingToDevice = false,
}: TapStepsPaneProps) {
  const [aiExpanded, setAiExpanded] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [textDrafts, setTextDrafts] = useState<Record<string, { target?: string; input?: string }>>(
    {},
  );
  const [runningBlockId, setRunningBlockId] = useState<string | null>(null);
  const [internalSaving, setInternalSaving] = useState(false);

  const handleSelectBlock = (block: Block) => {
    if (selectedBlockId === block.id) {
      setSelectedBlockId(null);
      return;
    }
    const fields = extractInlineBlockFields(block);
    setTextDrafts((prev) => ({
      ...prev,
      [block.id]: {
        target: fields.targetText,
        input: fields.inputText,
      },
    }));
    setSelectedBlockId(block.id);
  };

  const handleMoveBlock = (id: string, dir: "up" | "down") => {
    onChangeProject(moveBlockAtPath(project, [], id, dir));
  };

  const handleDuplicateBlock = (id: string) => {
    onChangeProject(duplicateBlockAtPath(project, [], id), "已复制步骤");
  };

  const handleDeleteBlock = (id: string) => {
    if (selectedBlockId === id) setSelectedBlockId(null);
    onChangeProject(deleteBlockAtPath(project, [], id), "已删除步骤（可撤销）");
  };

  const toggleGuard = (key: keyof StudioGuards) => {
    onChangeGuards({ ...guards, [key]: !guards[key] });
  };

  const handleInlinePatch = (block: Block, patch: InlineBlockPatch) => {
    try {
      const next = applyInlineBlockEdit(project, block, patch);
      onChangeProject(next);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : "修改步骤参数失败。", "error");
    }
  };

  const handleRunStep = async (block: Block) => {
    if (onRunSingleBlock) {
      setRunningBlockId(block.id);
      try {
        await onRunSingleBlock(block);
      } finally {
        setRunningBlockId((cur) => (cur === block.id ? null : cur));
      }
      return;
    }
    if (!session) {
      onNotice?.("请先连接 AutoJs6 设备后再试跑单步。", "warn");
      return;
    }
    const tool = findRunnableScriptTool(session.tools);
    if (!tool) {
      onNotice?.("当前设备未提供脚本运行工具。", "warn");
      return;
    }
    setRunningBlockId(block.id);
    try {
      const singleProject: Project = { ...cloneProject(project), root: [block], modules: [] };
      const singleCode = wrapScriptWithGuards(generateCode(singleProject), guards);
      const args = buildScriptRunArguments(tool, singleCode, "studio-single-step.js");
      const res = await session.client.callTool(tool, args, session.mode, session.protocolVersion);
      const isErr = isRecord(res) && res.isError === true;
      const text = parseToolResultText(res);
      onNotice?.(
        isErr
          ? `单步试跑失败：${text || "请检查设备状态"}`
          : `单步试跑完成${text ? `：${text.slice(0, 80)}` : ""}`,
        isErr ? "error" : "success",
      );
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : "单步试跑失败。", "error");
    } finally {
      setRunningBlockId((cur) => (cur === block.id ? null : cur));
    }
  };

  const handleSaveDevice = async () => {
    if (onSaveToDevice) {
      await onSaveToDevice();
      return;
    }
    if (!session) {
      onNotice?.("请先连接 AutoJs6 设备后再保存到手机。", "warn");
      return;
    }
    setInternalSaving(true);
    try {
      const scriptCode = code ?? wrapScriptWithGuards(generateCode(project), guards);
      const filename = getScriptFilename(project);
      const res = await saveScriptToDevice(session, filename, scriptCode);
      onNotice?.(res.message, res.ok ? "success" : "error");
    } finally {
      setInternalSaving(false);
    }
  };

  const activeDiff = lastAiDiff && lastAiDiff.projectId === project.id ? lastAiDiff : null;
  const canSave = Boolean(onSaveToDevice || session);
  const isSaving = savingToDevice || internalSaving;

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
              {guards.ratioCoords ? "✓ " : ""}坐标点击 + 防 H5 点不中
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
                用白话让 AI 改步骤…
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
              <View style={local.aiBtnGroup}>
                {rewriting && onCancelRewrite ? (
                  <StudioButton
                    label="取消"
                    variant="danger"
                    size="sm"
                    icon="x"
                    onPress={onCancelRewrite}
                  />
                ) : null}
                <StudioButton
                  label={rewriting ? "改写中…" : "立即应用"}
                  variant="primary"
                  size="sm"
                  icon="zap"
                  loading={rewriting}
                  disabled={!prompt.trim() || rewriting}
                  onPress={onRewrite}
                />
              </View>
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
        <View style={local.headerRight}>
          <StudioButton
            label="保存到手机"
            variant="secondary"
            size="sm"
            icon="smartphone"
            loading={isSaving}
            disabled={!canSave || project.root.length === 0}
            onPress={() => void handleSaveDevice()}
          />
          <Pressable onPress={onOpenAdvancedBlocks} style={s.advLink}>
            <AppText style={s.advLinkText}>专业积木视图</AppText>
            <Feather name="chevron-right" size={13} color={STUDIO_COLORS.textMuted} />
          </Pressable>
        </View>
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
            <AppText style={s.emptyStepsText}>暂无步骤，去「点屏幕录步骤」点选控件即可添加</AppText>
          </View>
        ) : (
          project.root.map((block, idx) => {
            const info = describeBlockHuman(block);
            const selected = selectedBlockId === block.id;
            const fields = selected ? extractInlineBlockFields(block) : {};
            const draft = textDrafts[block.id];
            const targetVal = draft?.target ?? fields.targetText ?? "";
            const inputVal = draft?.input ?? fields.inputText ?? "";
            const hasTextChanges =
              (fields.targetText !== undefined && targetVal !== fields.targetText) ||
              (fields.inputText !== undefined && inputVal !== fields.inputText);

            const badgeColor =
              info.tone === "warn"
                ? STUDIO_COLORS.warn
                : info.tone === "cyan"
                  ? STUDIO_COLORS.cyan
                  : STUDIO_COLORS.accent;

            return (
              <View key={block.id} style={[s.stepCard, selected && s.stepCardSelected]}>
                <Pressable onPress={() => handleSelectBlock(block)} style={s.stepRow}>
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
                  <View style={local.expandedBody}>
                    {fields.waitSec !== undefined ||
                    fields.onMissing !== undefined ||
                    fields.targetText !== undefined ||
                    fields.inputText !== undefined ? (
                      <View style={local.inlineEditBox}>
                        {fields.waitSec !== undefined ? (
                          <View style={local.inlineRow}>
                            <AppText style={local.inlineLabel}>
                              {fields.waitLabel ?? "等待秒数"}
                            </AppText>
                            <View style={s.stepper}>
                              <Pressable
                                onPress={() =>
                                  handleInlinePatch(block, {
                                    waitSec: Math.max(0, (fields.waitSec ?? 0) - 1),
                                  })
                                }
                                style={local.miniStepBtn}
                              >
                                <AppText style={s.stepBtnText}>-</AppText>
                              </Pressable>
                              <AppText style={s.stepVal}>{fields.waitSec}s</AppText>
                              <Pressable
                                onPress={() =>
                                  handleInlinePatch(block, {
                                    waitSec: Math.min(120, (fields.waitSec ?? 0) + 1),
                                  })
                                }
                                style={local.miniStepBtn}
                              >
                                <AppText style={s.stepBtnText}>+</AppText>
                              </Pressable>
                            </View>
                          </View>
                        ) : null}

                        {fields.onMissing !== undefined ? (
                          <View style={local.inlineRow}>
                            <AppText style={local.inlineLabel}>找不到时</AppText>
                            <View style={s.missingRow}>
                              {MISSING_POLICIES.map((opt) => {
                                const active = fields.onMissing === opt.key;
                                return (
                                  <Pressable
                                    key={opt.key}
                                    onPress={() => handleInlinePatch(block, { onMissing: opt.key })}
                                    style={[s.missingChip, active && s.missingChipActive]}
                                  >
                                    <AppText style={[s.missingText, active && s.missingTextActive]}>
                                      {opt.label}
                                    </AppText>
                                  </Pressable>
                                );
                              })}
                            </View>
                          </View>
                        ) : null}

                        {fields.targetText !== undefined ? (
                          <View style={local.textFieldCol}>
                            <AppText style={local.inlineLabel}>
                              {fields.targetLabel ?? "目标文本"}
                            </AppText>
                            <View style={local.textFieldRow}>
                              <AppTextInput
                                value={targetVal}
                                onChangeText={(val) =>
                                  setTextDrafts((prev) => ({
                                    ...prev,
                                    [block.id]: { ...prev[block.id], target: val },
                                  }))
                                }
                                onBlur={() => {
                                  if (targetVal !== fields.targetText) {
                                    handleInlinePatch(block, { targetText: targetVal });
                                  }
                                }}
                                placeholder="输入目标文本…"
                                placeholderTextColor={STUDIO_COLORS.textMuted}
                                style={local.inlineTextInput}
                              />
                              {hasTextChanges ? (
                                <StudioButton
                                  label="应用"
                                  variant="primary"
                                  size="sm"
                                  onPress={() =>
                                    handleInlinePatch(block, { targetText: targetVal })
                                  }
                                />
                              ) : null}
                            </View>
                          </View>
                        ) : null}

                        {fields.inputText !== undefined ? (
                          <View style={local.textFieldCol}>
                            <AppText style={local.inlineLabel}>输入文字</AppText>
                            <View style={local.textFieldRow}>
                              <AppTextInput
                                value={inputVal}
                                onChangeText={(val) =>
                                  setTextDrafts((prev) => ({
                                    ...prev,
                                    [block.id]: { ...prev[block.id], input: val },
                                  }))
                                }
                                onBlur={() => {
                                  if (inputVal !== fields.inputText) {
                                    handleInlinePatch(block, { inputText: inputVal });
                                  }
                                }}
                                placeholder="要输入的文字…"
                                placeholderTextColor={STUDIO_COLORS.textMuted}
                                style={local.inlineTextInput}
                              />
                              {hasTextChanges ? (
                                <StudioButton
                                  label="应用"
                                  variant="primary"
                                  size="sm"
                                  onPress={() => handleInlinePatch(block, { inputText: inputVal })}
                                />
                              ) : null}
                            </View>
                          </View>
                        ) : null}
                      </View>
                    ) : null}

                    <View style={s.stepActions}>
                      <View style={local.actionsLeftWrap}>
                        <StudioButton
                          label="试跑此步"
                          variant="secondary"
                          size="sm"
                          icon="play"
                          loading={runningBlockId === block.id}
                          disabled={!onRunSingleBlock && !session}
                          onPress={() => void handleRunStep(block)}
                        />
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
            {deviceRunResult.ok ? "试跑完成" : "试跑失败"}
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

const local = StyleSheet.create({
  aiBtnGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  expandedBody: {
    gap: SPACE.sm,
  },
  inlineEditBox: {
    backgroundColor: STUDIO_COLORS.bg,
    borderRadius: RADIUS.sm,
    padding: SPACE.sm,
    gap: SPACE.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  inlineLabel: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    fontWeight: "600",
  },
  miniStepBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
  },
  textFieldCol: {
    gap: 4,
  },
  textFieldRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  inlineTextInput: {
    flex: 1,
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    color: STUDIO_COLORS.text,
    ...TYPO.caption,
  },
  actionsLeftWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 4,
    flex: 1,
  },
});
