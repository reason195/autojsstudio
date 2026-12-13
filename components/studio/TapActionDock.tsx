import { Feather } from "@expo/vector-icons";
import { memo, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { tapStyles as s } from "@/components/studio/tap-record-styles";
import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { Block, BlockType } from "@/lib/autojs/models";
import { shortId } from "@/lib/autojs/selector-codegen";
import {
  checkSelectorMatches,
  executeTapActionOnDevice,
  nodeToMcpSelector,
  type DeviceTapAction,
  type SelectorCheckResult,
  type SwipeDirection,
  type SwipeSpan,
} from "@/lib/mcp/device-actions";
import type { McpSession } from "@/lib/mcp/session";
import type { UiNode, UiSnapshot } from "@/lib/mcp/ui-tree";
import {
  describeNodeRoleTag,
  formatNodeSemanticLabel,
  isTaskEntryNode,
  resolveEffectiveClickTarget,
  type GestureDirection,
  type OnMissingPolicy,
  type TapActionKind,
} from "@/lib/studio/tap-builder";

export type TapActionDockOptions = {
  waitSec: number;
  onMissing: OnMissingPolicy;
  inputText: string;
  swipeDir?: SwipeDirection;
  swipeSpan?: SwipeSpan;
  scrollWhileWait?: boolean;
  packageName?: string;
  targetNode?: UiNode | null;
  targetRatioPoint?: [number, number] | null;
};

export type TapActionDockProps = {
  selectedNode: UiNode | null;
  ratioPoint: [number, number] | null;
  gestureDir: GestureDirection;
  onGestureDirChange: (dir: GestureDirection) => void;
  dockAtTop: boolean;
  /** 贴底时离画面底部的距离：平时贴边，跨 App 时才给底部手势条让位。 */
  bottomOffset: number;
  /** 贴顶时离画面顶部的距离：跨 App 时下面还多一条黄色横幅，要跟着下移。 */
  topOffset: number;
  maxHeight: number;
  onAddAction: (action: TapActionKind, opts: TapActionDockOptions) => void;
  onClose: () => void;
  /** 同一点命中的全部候选节点（按相关性排序），用于切换重叠控件。 */
  hitNodes?: UiNode[];
  /** 当前高亮候选节点索引（对应 hitNodes 或 snapshot.nodes）。 */
  activeNodeIdx?: number;
  /** 完整控件树（未传时退回 snapshot?.nodes 或 hitNodes 查找父容器）。 */
  allNodes?: UiNode[];
  snapshot?: UiSnapshot | null;
  session?: McpSession | null;
  hostPackage?: string;
  liveSync?: boolean;
  onSelectCandidateNode?: (node: UiNode) => void;
  onInsertBlock?: (block: { type: BlockType; params: Block["params"] }) => void;
  onExecuteOnDevice?: (action: DeviceTapAction, opts: TapActionDockOptions) => void | Promise<void>;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
};

const MISSING_OPTIONS: { key: OnMissingPolicy; label: string }[] = [
  { key: "skip", label: "找不到跳过" },
  { key: "retry", label: "等会重试" },
  { key: "pause", label: "暂停提醒" },
];

const SWIPE_DIRS: { dir: SwipeDirection; arrow: string; label: string }[] = [
  { dir: "up", arrow: "↑", label: "上滑" },
  { dir: "down", arrow: "↓", label: "下滑" },
  { dir: "left", arrow: "←", label: "左滑" },
  { dir: "right", arrow: "→", label: "右滑" },
];

function isUsableParentCandidate(cand: UiNode, child: UiNode, screenArea: number): boolean {
  const cw = Math.max(0, cand.bounds.right - cand.bounds.left);
  const ch = Math.max(0, cand.bounds.bottom - cand.bounds.top);
  const candArea = cw * ch;
  if (candArea <= 0) return false;
  if (!cand.text.trim() && !cand.desc.trim() && !cand.editable && candArea >= screenArea * 0.55) {
    return false;
  }
  const sameBox =
    Math.abs(cand.bounds.left - child.bounds.left) <= 8 &&
    Math.abs(cand.bounds.top - child.bounds.top) <= 8 &&
    Math.abs(cand.bounds.right - child.bounds.right) <= 8 &&
    Math.abs(cand.bounds.bottom - child.bounds.bottom) <= 8;
  return !sameBox || Boolean(cand.clickable && !child.clickable);
}

function findParentCandidate(
  node: UiNode | null,
  allNodes: UiNode[],
  hitNodes?: UiNode[],
  screen?: { width: number; height: number },
): UiNode | null {
  if (!node) return null;
  const screenArea =
    screen && screen.width > 0 && screen.height > 0 ? screen.width * screen.height : 1080 * 2400;
  let cur: UiNode | null = node;
  const seen = new Set<number>([node.index]);
  for (let step = 0; step < 10 && cur && cur.parentIndex >= 0; step++) {
    const parentIdx: number = cur.parentIndex;
    const nextNode: UiNode | null =
      allNodes[parentIdx] ??
      allNodes.find((item) => item.index === parentIdx) ??
      hitNodes?.find((item) => item.index === parentIdx) ??
      null;
    if (!nextNode || seen.has(nextNode.index)) break;
    seen.add(nextNode.index);
    if (isUsableParentCandidate(nextNode, node, screenArea)) return nextNode;
    cur = nextNode;
  }
  if (!hitNodes || hitNodes.length <= 1) return null;
  return (
    hitNodes.find(
      (item) =>
        item.index !== node.index &&
        item.depth < node.depth &&
        item.bounds.left <= node.bounds.left &&
        item.bounds.top <= node.bounds.top &&
        item.bounds.right >= node.bounds.right &&
        item.bounds.bottom >= node.bounds.bottom &&
        isUsableParentCandidate(item, node, screenArea),
    ) ?? null
  );
}

export const TapActionDock = memo(function TapActionDock({
  selectedNode,
  ratioPoint,
  gestureDir,
  onGestureDirChange,
  dockAtTop,
  bottomOffset,
  topOffset,
  maxHeight,
  onAddAction,
  onClose,
  hitNodes,
  allNodes,
  snapshot,
  session,
  hostPackage,
  liveSync = true,
  onSelectCandidateNode,
  onInsertBlock,
  onExecuteOnDevice,
  onNotice,
}: TapActionDockProps) {
  const [waitSec, setWaitSec] = useState<number>(2);
  const [onMissing, setOnMissing] = useState<OnMissingPolicy>("skip");
  const [inputDraft, setInputDraft] = useState<string>("");
  const [forceShowInput, setForceShowInput] = useState<boolean>(false);
  const [moreExpanded, setMoreExpanded] = useState<boolean>(false);
  const [swipeSpan, setSwipeSpan] = useState<SwipeSpan>("step");
  const [selectorCheck, setSelectorCheck] = useState<{
    nodeKey: string;
    loading: boolean;
    result: SelectorCheckResult | null;
  } | null>(null);

  const treeNodes = useMemo(() => allNodes ?? snapshot?.nodes ?? [], [allNodes, snapshot?.nodes]);
  const currentNodeKey = selectedNode
    ? `${selectedNode.index}:${selectedNode.id}:${selectedNode.text}`
    : "";

  useEffect(() => {
    if (!session || !selectedNode) return;
    const selector = nodeToMcpSelector(selectedNode, treeNodes);
    if (Object.keys(selector).length === 0) return;

    let cancelled = false;
    setSelectorCheck({ nodeKey: currentNodeKey, loading: true, result: null });
    void checkSelectorMatches(session, selector)
      .then((res) => {
        if (!cancelled) {
          setSelectorCheck({ nodeKey: currentNodeKey, loading: false, result: res });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectorCheck({ nodeKey: currentNodeKey, loading: false, result: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [session, selectedNode, treeNodes, currentNodeKey]);

  const parentNode = useMemo(
    () => findParentCandidate(selectedNode, treeNodes, hitNodes, snapshot?.screen),
    [selectedNode, treeNodes, hitNodes, snapshot?.screen],
  );

  const effectiveResolution = useMemo(
    () => (selectedNode ? resolveEffectiveClickTarget(selectedNode, treeNodes) : null),
    [selectedNode, treeNodes],
  );

  const activePackage =
    selectedNode?.packageName?.trim() ||
    snapshot?.window?.packageName?.trim() ||
    hostPackage?.trim() ||
    "";

  if (!selectedNode && !ratioPoint) {
    return null;
  }

  const runLiveSync = (action: DeviceTapAction, opts: TapActionDockOptions) => {
    const resolvedNode = opts.targetNode !== undefined ? opts.targetNode : selectedNode;
    const resolvedRatio = opts.targetRatioPoint !== undefined ? opts.targetRatioPoint : ratioPoint;
    if (onExecuteOnDevice) {
      void onExecuteOnDevice(action, {
        ...opts,
        targetNode: resolvedNode,
        targetRatioPoint: resolvedRatio,
      });
      return;
    }
    if (session && liveSync) {
      void executeTapActionOnDevice(session, action, {
        node: resolvedNode,
        snapshot,
        ratioPoint: resolvedRatio ?? undefined,
        inputText: opts.inputText,
        waitSec: opts.waitSec,
        swipeDir: opts.swipeDir,
        swipeSpan: opts.swipeSpan ?? swipeSpan,
        gestureDir,
        packageName: opts.packageName ?? activePackage,
        hostPackage,
      }).then((res) => {
        if (!res.ok) onNotice?.(res.message, "warn");
      });
    }
  };

  const trigger = (action: TapActionKind, overrides?: Partial<TapActionDockOptions>) => {
    const targetNode = selectedNode;
    const targetRatioPoint = ratioPoint;
    const opts: TapActionDockOptions = {
      waitSec,
      onMissing,
      inputText: inputDraft,
      swipeSpan,
      scrollWhileWait: true,
      targetNode,
      targetRatioPoint,
      ...overrides,
    };
    onAddAction(action, opts);
    runLiveSync(action, opts);
  };

  const triggerTaskWithFollowUp = (followUp: "waitCountdown" | "waitSec") => {
    const targetNode = selectedNode;
    const targetRatioPoint = ratioPoint;
    const followWaitSec = followUp === "waitCountdown" ? 15 : Math.max(5, waitSec);
    const clickOpts: TapActionDockOptions = {
      waitSec: 2,
      onMissing,
      inputText: inputDraft,
      targetNode,
      targetRatioPoint,
    };
    const followOpts: TapActionDockOptions = {
      waitSec: followWaitSec,
      onMissing,
      inputText: inputDraft,
      scrollWhileWait: true,
      targetNode,
      targetRatioPoint,
    };
    onAddAction("click", clickOpts);
    onAddAction(followUp, followOpts);
    // 同步模式只真实点击进入落地页；后续等倒计时/等待已在步骤里记录，等待真机页面刷新后再由落地页助手衔接。
    runLiveSync("click", clickOpts);
  };

  const handleInputAction = () => {
    const inputVisible = Boolean(selectedNode?.editable || forceShowInput);
    if (!inputVisible && !inputDraft.trim()) {
      setForceShowInput(true);
      return;
    }
    trigger("inputText");
    setForceShowInput(false);
  };

  const handleSwipeDir = (dir: SwipeDirection) => {
    const targetNode = selectedNode;
    const targetRatioPoint = ratioPoint;
    const opts: TapActionDockOptions = {
      waitSec,
      onMissing,
      inputText: inputDraft,
      swipeDir: dir,
      swipeSpan,
      targetNode,
      targetRatioPoint,
    };
    onAddAction("swipeDir", opts);
    runLiveSync("swipeDir", opts);
    onClose();
  };

  const handleWaitForElement = () => {
    const targetNode = selectedNode;
    const targetRatioPoint = ratioPoint;
    if (!targetNode) return;
    const timeoutMs = Math.max(1000, Math.round((waitSec || 5) * 1000));
    const opts: TapActionDockOptions = {
      waitSec,
      onMissing,
      inputText: inputDraft,
      targetNode,
      targetRatioPoint,
    };
    if (onInsertBlock) {
      const idKey = targetNode.id.trim() ? shortId(targetNode.id.trim()) : "";
      const textKey = targetNode.text.trim();
      const descKey = targetNode.desc.trim();
      onInsertBlock({
        type: "waitForElement",
        params: {
          ...(idKey ? { id: idKey } : {}),
          ...(textKey ? { text: textKey } : {}),
          ...(!idKey && !textKey && descKey ? { desc: descKey } : {}),
          timeout: timeoutMs,
        },
      });
      onNotice?.(`已添加等待控件「${formatNodeSemanticLabel(targetNode, treeNodes)}」`, "success");
    }
    runLiveSync("waitForElement", opts);
    onClose();
  };

  const handleLaunchApp = () => {
    const targetNode = selectedNode;
    const targetRatioPoint = ratioPoint;
    if (!activePackage) {
      onNotice?.("未识别到当前 App 包名，请先读取画面或连接设备。", "warn");
      return;
    }
    const opts: TapActionDockOptions = {
      waitSec,
      onMissing,
      inputText: inputDraft,
      packageName: activePackage,
      targetNode,
      targetRatioPoint,
    };
    if (onInsertBlock) {
      onInsertBlock({
        type: "launchApp",
        params: { packageName: activePackage },
      });
      onNotice?.(`已添加启动应用：${activePackage}`, "success");
    }
    runLiveSync("launchApp", opts);
    onClose();
  };

  const showInputBox = Boolean(selectedNode?.editable || forceShowInput);
  const isTaskEntry =
    isTaskEntryNode(selectedNode) || isTaskEntryNode(effectiveResolution?.target ?? null);
  const quickWaitSec = Math.max(5, waitSec || 5);
  const activeCheck =
    selectorCheck && selectorCheck.nodeKey === currentNodeKey ? selectorCheck : null;
  const checkCount = activeCheck?.result?.count ?? null;
  const rowAnchorLabel = effectiveResolution?.anchorText ?? "";
  const effectiveTargetLabel = effectiveResolution?.target
    ? formatNodeSemanticLabel(effectiveResolution.target, treeNodes)
    : "";
  const showAnchorBadge = Boolean(
    rowAnchorLabel &&
    effectiveTargetLabel &&
    (effectiveResolution?.redirectedFromParent || (checkCount !== null && checkCount !== 1)),
  );

  // 默认收紧高度（约占可用画布 46% 以内），避免半屏遮挡；展开更多动作时适度放宽。
  const compactCap = Math.max(180, Math.round(maxHeight * 0.74));
  const scrollMaxHeight = moreExpanded
    ? Math.max(compactCap, Math.min(maxHeight, 330))
    : Math.min(maxHeight, compactCap);

  return (
    <View
      style={[
        s.actionDock,
        local.compactDock,
        dockAtTop
          ? [s.actionDockTop, { top: topOffset }]
          : [s.actionDockBottom, { bottom: bottomOffset }],
      ]}
    >
      <ScrollView
        style={{ maxHeight: scrollMaxHeight }}
        nestedScrollEnabled
        showsVerticalScrollIndicator
      >
        <View style={local.stack}>
          <View style={s.actionDockHead}>
            <View style={local.titleWrap}>
              <AppText style={s.actionDockTitle} numberOfLines={1}>
                {selectedNode
                  ? `「${formatNodeSemanticLabel(selectedNode, treeNodes)}」`
                  : `位置 (${Math.round((ratioPoint?.[0] ?? 0) * 100)}%, ${Math.round((ratioPoint?.[1] ?? 0) * 100)}%)`}
              </AppText>
              {showAnchorBadge ? (
                <View style={[local.matchBadge, local.matchOk]}>
                  <AppText
                    style={[local.matchText, { color: STUDIO_COLORS.accent }]}
                    numberOfLines={1}
                  >
                    {`同行定位 · 「${rowAnchorLabel}」→「${effectiveTargetLabel}」`}
                  </AppText>
                </View>
              ) : activeCheck ? (
                <View
                  style={[
                    local.matchBadge,
                    activeCheck.loading
                      ? local.matchNeutral
                      : checkCount === 1
                        ? local.matchOk
                        : checkCount !== null
                          ? local.matchWarn
                          : local.matchNeutral,
                  ]}
                >
                  <AppText
                    style={[
                      local.matchText,
                      checkCount === 1
                        ? { color: STUDIO_COLORS.accent }
                        : checkCount !== null
                          ? { color: STUDIO_COLORS.warn }
                          : { color: STUDIO_COLORS.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {activeCheck.loading
                      ? "校验中…"
                      : checkCount === 1
                        ? "唯一命中 (1)"
                        : checkCount === 0
                          ? `未命中${activeCheck.result?.explanation ? ` · ${activeCheck.result.explanation}` : ""}`
                          : checkCount !== null
                            ? `命中 ${checkCount} 个（易误点）`
                            : "本地节点"}
                  </AppText>
                </View>
              ) : null}
            </View>

            <View style={s.actionDockHeadRight}>
              {parentNode && onSelectCandidateNode ? (
                <Pressable
                  onPress={() => onSelectCandidateNode(parentNode)}
                  style={local.parentBtn}
                  accessibilityRole="button"
                  accessibilityLabel="选父容器"
                >
                  <Feather name="corner-left-up" size={11} color={STUDIO_COLORS.cyan} />
                  <AppText style={local.parentBtnText}>选父容器</AppText>
                </Pressable>
              ) : null}
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="关闭操作菜单"
                hitSlop={8}
                style={s.dockCloseBtn}
              >
                <Feather name="x" size={16} color={STUDIO_COLORS.textSecondary} />
              </Pressable>
            </View>
          </View>

          {hitNodes && hitNodes.length > 1 && onSelectCandidateNode ? (
            <ScrollView
              horizontal
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={local.candidatesRow}
            >
              <AppText style={local.candLabel}>层级 {hitNodes.length}:</AppText>
              {hitNodes.map((cand, idx) => {
                const isActive = cand.index === selectedNode?.index;
                return (
                  <Pressable
                    key={`${cand.key}-${cand.index}-${idx}`}
                    onPress={() => onSelectCandidateNode(cand)}
                    style={({ pressed }) => [
                      local.candChip,
                      isActive && local.candChipActive,
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <AppText
                      style={[local.candChipText, isActive && local.candChipTextActive]}
                      numberOfLines={1}
                    >
                      {formatNodeSemanticLabel(cand, treeNodes)} ·{" "}
                      {describeNodeRoleTag(cand, selectedNode)}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {showInputBox ? (
            <AppTextInput
              value={inputDraft}
              onChangeText={setInputDraft}
              placeholder={
                selectedNode?.editable
                  ? "输入要填写的文字内容…"
                  : "输入要填入的文字（将先点击聚焦再写入）…"
              }
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.inlineInput}
            />
          ) : null}

          {isTaskEntry ? (
            <View style={local.taskComboRow}>
              <AppText style={local.taskComboLabel}>落地页任务推荐</AppText>
              <View style={local.taskComboBtns}>
                <Pressable
                  onPress={() => triggerTaskWithFollowUp("waitCountdown")}
                  style={({ pressed }) => [local.taskComboBtnPrimary, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                  accessibilityLabel="点完等倒计时"
                >
                  <Feather name="clock" size={11} color={STUDIO_COLORS.onAccent} />
                  <AppText style={local.taskComboBtnPrimaryText}>点完等倒计时(15s)</AppText>
                </Pressable>
                <Pressable
                  onPress={() => triggerTaskWithFollowUp("waitSec")}
                  style={({ pressed }) => [local.taskComboBtn, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                  accessibilityLabel="点完等指定秒数"
                >
                  <AppText style={local.taskComboBtnText}>点完等 {quickWaitSec}s</AppText>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* 高频主动作行：点击/找字 + 等待/倒计时 + 安全返回 + 更多动作 */}
          <View style={local.primaryRow}>
            <StudioButton
              label="点击控件"
              variant="primary"
              size="sm"
              icon="mouse-pointer"
              disabled={!selectedNode && !ratioPoint}
              onPress={() => trigger("click")}
            />
            <StudioButton
              label="找字点击"
              variant="secondary"
              size="sm"
              icon="crosshair"
              disabled={!selectedNode && !ratioPoint}
              onPress={() => trigger("ocrClick")}
            />
            {showInputBox ? (
              <StudioButton
                label="确认填入"
                variant="primary"
                size="sm"
                icon="type"
                onPress={handleInputAction}
              />
            ) : null}
            <StudioButton
              label={`等 ${quickWaitSec}s`}
              variant="secondary"
              size="sm"
              icon="clock"
              onPress={() => trigger("waitSec", { waitSec: quickWaitSec })}
            />
            <StudioButton
              label="等倒计时"
              variant="secondary"
              size="sm"
              icon="activity"
              onPress={() =>
                trigger("waitCountdown", {
                  waitSec: Math.max(12, waitSec || 15),
                  scrollWhileWait: true,
                })
              }
            />
            <StudioButton
              label="安全返回"
              variant="ghost"
              size="sm"
              icon="arrow-left"
              onPress={() => trigger("safeBack")}
            />
            <Pressable
              onPress={() => setMoreExpanded((v) => !v)}
              style={[local.moreToggle, moreExpanded && local.moreToggleActive]}
              accessibilityRole="button"
              accessibilityLabel="更多动作"
            >
              <AppText style={[local.moreToggleText, moreExpanded && local.moreToggleTextActive]}>
                {moreExpanded ? "收起 ▴" : "更多动作 ▾"}
              </AppText>
            </Pressable>
          </View>

          {moreExpanded ? (
            <View style={local.moreSection}>
              <View style={local.primaryRow}>
                {!showInputBox ? (
                  <StudioButton
                    label="填入文字"
                    variant="secondary"
                    size="sm"
                    icon="type"
                    onPress={handleInputAction}
                  />
                ) : null}
                {selectedNode ? (
                  <StudioButton
                    label="等待控件"
                    variant="secondary"
                    size="sm"
                    icon="loader"
                    onPress={handleWaitForElement}
                  />
                ) : null}
                {activePackage ? (
                  <StudioButton
                    label="启动当前 App"
                    variant="secondary"
                    size="sm"
                    icon="play-circle"
                    onPress={handleLaunchApp}
                  />
                ) : null}
                <StudioButton
                  label="慢滑浏览"
                  variant="secondary"
                  size="sm"
                  icon="clock"
                  onPress={() => trigger("browse")}
                />
                <StudioButton
                  label="切回原 App"
                  variant="secondary"
                  size="sm"
                  icon="corner-up-left"
                  onPress={() => trigger("crossReturn")}
                />
                {selectedNode ? (
                  <StudioButton
                    label="设为锚点"
                    variant="ghost"
                    size="sm"
                    icon="anchor"
                    onPress={() => trigger("anchor")}
                  />
                ) : null}
                <View style={s.dirToggle}>
                  <Pressable
                    onPress={() => onGestureDirChange("right")}
                    style={[s.dirBtn, gestureDir === "right" && s.dirBtnActive]}
                  >
                    <AppText style={[s.dirText, gestureDir === "right" && s.dirTextActive]}>
                      右滑切回
                    </AppText>
                  </Pressable>
                  <Pressable
                    onPress={() => onGestureDirChange("left")}
                    style={[s.dirBtn, gestureDir === "left" && s.dirBtnActive]}
                  >
                    <AppText style={[s.dirText, gestureDir === "left" && s.dirTextActive]}>
                      左滑切回
                    </AppText>
                  </Pressable>
                </View>
              </View>

              <View style={local.swipeRow}>
                <View style={local.swipeSpanWrap}>
                  <AppText style={s.policyLabel}>方向滑动</AppText>
                  <View style={local.spanToggle}>
                    <Pressable
                      onPress={() => setSwipeSpan("step")}
                      style={[local.spanBtn, swipeSpan === "step" && local.spanBtnActive]}
                    >
                      <AppText
                        style={[local.spanBtnText, swipeSpan === "step" && local.spanBtnTextActive]}
                      >
                        轻滑1/4屏
                      </AppText>
                    </Pressable>
                    <Pressable
                      onPress={() => setSwipeSpan("half")}
                      style={[local.spanBtn, swipeSpan === "half" && local.spanBtnActive]}
                    >
                      <AppText
                        style={[local.spanBtnText, swipeSpan === "half" && local.spanBtnTextActive]}
                      >
                        半屏
                      </AppText>
                    </Pressable>
                  </View>
                </View>
                <View style={local.swipeChips}>
                  {SWIPE_DIRS.map((item) => (
                    <Pressable
                      key={item.dir}
                      onPress={() => handleSwipeDir(item.dir)}
                      style={local.swipeChip}
                    >
                      <AppText style={local.swipeChipText}>
                        {item.arrow} {item.label}
                      </AppText>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          ) : null}

          {/* Compact Wait & Missing Policy Row */}
          <View style={s.policyRow}>
            <View style={s.stepper}>
              <AppText style={s.policyLabel}>执行后停</AppText>
              <Pressable onPress={() => setWaitSec((v) => Math.max(0, v - 1))} style={s.stepBtn}>
                <AppText style={s.stepBtnText}>-</AppText>
              </Pressable>
              <AppText style={s.stepVal}>{waitSec}s</AppText>
              <Pressable onPress={() => setWaitSec((v) => Math.min(30, v + 1))} style={s.stepBtn}>
                <AppText style={s.stepBtnText}>+</AppText>
              </Pressable>
            </View>

            <View style={s.missingRow}>
              {MISSING_OPTIONS.map((opt) => {
                const active = onMissing === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setOnMissing(opt.key)}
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
        </View>
      </ScrollView>
    </View>
  );
});

const local = StyleSheet.create({
  compactDock: {
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: SPACE.sm,
  },
  stack: {
    gap: 6,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  matchBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    maxWidth: 160,
  },
  matchOk: {
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  matchWarn: {
    backgroundColor: STUDIO_COLORS.warnSoft,
  },
  matchNeutral: {
    backgroundColor: STUDIO_COLORS.bg,
  },
  matchText: {
    fontSize: 10,
    fontWeight: "700",
  },
  parentBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.cyanSoft,
  },
  parentBtnText: {
    fontSize: 11,
    fontWeight: "700",
    color: STUDIO_COLORS.cyan,
  },
  candidatesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 2,
  },
  candLabel: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
    fontSize: 11,
  },
  candChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.bg,
    maxWidth: 180,
  },
  candChipActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  candChipText: {
    fontSize: 11,
    color: STUDIO_COLORS.textSecondary,
    fontWeight: "600",
  },
  candChipTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  primaryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  moreToggle: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  moreToggleActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  moreToggleText: {
    fontSize: 11,
    fontWeight: "600",
    color: STUDIO_COLORS.textSecondary,
  },
  moreToggleTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  moreSection: {
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  swipeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    flexWrap: "wrap",
  },
  swipeSpanWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  spanToggle: {
    flexDirection: "row",
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.bg,
    padding: 2,
    gap: 2,
  },
  spanBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.sm - 2,
  },
  spanBtnActive: {
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  spanBtnText: {
    fontSize: 10,
    fontWeight: "600",
    color: STUDIO_COLORS.textMuted,
  },
  spanBtnTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  taskComboRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    flexWrap: "wrap",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.accentSoft,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  taskComboLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: STUDIO_COLORS.accent,
  },
  taskComboBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  taskComboBtnPrimary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.accent,
  },
  taskComboBtnPrimaryText: {
    fontSize: 11,
    fontWeight: "700",
    color: STUDIO_COLORS.onAccent,
  },
  taskComboBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
  },
  taskComboBtnText: {
    fontSize: 11,
    fontWeight: "600",
    color: STUDIO_COLORS.text,
  },
  swipeChips: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  swipeChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  swipeChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: STUDIO_COLORS.text,
  },
});
