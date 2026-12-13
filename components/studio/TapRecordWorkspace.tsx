import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View, type LayoutChangeEvent } from "react-native";

import { TapActionDock, type TapActionDockOptions } from "@/components/studio/TapActionDock";
import { TapScreenCanvas } from "@/components/studio/TapScreenCanvas";
import { TapStepsPane } from "@/components/studio/TapStepsPane";
import { tapStyles as s } from "@/components/studio/tap-record-styles";
import { AppText } from "@/components/ui/app-text";
import { STUDIO_COLORS } from "@/constants/studio-theme";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import type { Block, BlockType, DeviceRunResult, Project } from "@/lib/autojs/models";
import {
  executeTapActionOnDevice,
  type DeviceTapAction,
} from "@/lib/mcp/device-actions";
import type { McpSession } from "@/lib/mcp/session";
import { buildNodeLineage, type UiNode, type UiSnapshot } from "@/lib/mcp/ui-tree";
import {
  buildSelectorExprForNode,
  buildTapBlock,
  computeNodeRatio,
  describeBlockHuman,
  detectLandingContext,
  formatNodeLabel,
  isTaskEntryNode,
  snapshotTextSignature,
  type GestureDirection,
  type StudioGuards,
  type TapActionKind,
} from "@/lib/studio/tap-builder";

type ExtendedTapActionDockOptions = TapActionDockOptions & {
  targetNode?: UiNode | null;
  targetRatioPoint?: [number, number] | null;
};

export type TapRecordWorkspaceProps = {
  isWide?: boolean;
  project: Project;
  session: McpSession | null;
  guards: StudioGuards;
  onChangeGuards: (next: StudioGuards) => void;
  onInsertBlock: (block: { type: BlockType; params: Block["params"] }) => void;
  onChangeProject: (next: Project, notice?: string) => void;
  prompt: string;
  onChangePrompt: (value: string) => void;
  rewriting: boolean;
  onRewrite: () => void;
  onCancelRewrite?: () => void;
  canUndoAi: boolean;
  onUndoAi: () => void;
  lastAiDiff: AiRewriteDiffState | null;
  onDismissAiDiff: () => void;
  deviceRunResult: DeviceRunResult | null;
  code?: string;
  onOpenDevice: () => void;
  onOpenAdvancedBlocks: () => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
  liveSync?: boolean;
  onToggleLiveSync?: (next: boolean) => void;
};

export function TapRecordWorkspace({
  isWide = false,
  project,
  session,
  guards,
  onChangeGuards,
  onInsertBlock,
  onChangeProject,
  prompt,
  onChangePrompt,
  rewriting,
  onRewrite,
  onCancelRewrite,
  canUndoAi,
  onUndoAi,
  lastAiDiff,
  onDismissAiDiff,
  deviceRunResult,
  code,
  onOpenDevice,
  onOpenAdvancedBlocks,
  onNotice,
  liveSync: controlledLiveSync,
  onToggleLiveSync,
}: TapRecordWorkspaceProps) {
  const [mobilePane, setMobilePane] = useState<"screen" | "steps">("screen");
  const [snapshot, setSnapshot] = useState<UiSnapshot | null>(null);
  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number | null>(null);
  const [ratioPoint, setRatioPoint] = useState<[number, number] | null>(null);
  const [selectionViewportRatioY, setSelectionViewportRatioY] = useState<number>(0.5);
  const [hitNodes, setHitNodes] = useState<UiNode[]>([]);
  const [paneHeight, setPaneHeight] = useState<number>(520);
  const [internalLiveSync, setInternalLiveSync] = useState<boolean>(true);
  const [refreshSignal, setRefreshSignal] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const liveSync = controlledLiveSync ?? internalLiveSync;
  const handleToggleLiveSync = useCallback(
    (next: boolean) => {
      if (controlledLiveSync === undefined) {
        setInternalLiveSync(next);
      }
      onToggleLiveSync?.(next);
    },
    [controlledLiveSync, onToggleLiveSync],
  );

  const liveSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveSyncEpochRef = useRef(0);
  const syncingRef = useRef(false);
  useEffect(() => {
    return () => {
      liveSyncEpochRef.current += 1;
      syncingRef.current = false;
      if (liveSyncTimerRef.current) {
        clearTimeout(liveSyncTimerRef.current);
        liveSyncTimerRef.current = null;
      }
    };
  }, []);

  // 按会话 endpoint 分别记录「主 App 包名」：换设备自然失效，不需要 effect 里 setState。
  const [hostPackageByEndpoint, setHostPackageByEndpoint] = useState<Record<string, string>>({});
  const [anchorText, setAnchorText] = useState<string>("");
  const [gestureDir, setGestureDir] = useState<GestureDirection>("right");
  const [landingBar, setLandingBar] = useState<{ visible: boolean; reason: string }>({
    visible: false,
    reason: "",
  });
  const [landingSec, setLandingSec] = useState<number>(15);
  const pendingTaskClickRef = useRef<{
    isTaskEntry: boolean;
    prevActivity: string;
    prevPkg: string;
    prevSignature: string;
    clickedAt: number;
  } | null>(null);

  const handleSnapshotChange = useCallback((nextSnap: UiSnapshot | null) => {
    setSnapshot(nextSnap);
    if (!nextSnap) {
      setLandingBar({ visible: false, reason: "" });
      return;
    }
    const detection = detectLandingContext(nextSnap, pendingTaskClickRef.current);
    if (detection.detected) {
      setLandingBar({ visible: true, reason: detection.reason });
      setLandingSec(detection.suggestedSec);
      return;
    }
    const pending = pendingTaskClickRef.current;
    if (
      pending &&
      nextSnap.window?.activity &&
      nextSnap.window.activity === pending.prevActivity &&
      nextSnap.window.packageName === pending.prevPkg
    ) {
      setLandingBar((prev) => (prev.visible ? { visible: false, reason: "" } : prev));
    }
  }, []);

  const sessionEndpoint = session?.endpoint ?? null;
  const hostPackage = sessionEndpoint ? (hostPackageByEndpoint[sessionEndpoint] ?? "") : "";

  const selectedNode: UiNode | null = useMemo(() => {
    if (!snapshot || selectedNodeIdx === null) return null;
    return snapshot.nodes[selectedNodeIdx] ?? null;
  }, [snapshot, selectedNodeIdx]);

  // 选中后弹出的操作菜单浮在画面上：优先按节点在当前可见画布视口中的位置避让，避免滚动后算反遮挡选中框。
  const dockAtTop = Number.isFinite(selectionViewportRatioY)
    ? selectionViewportRatioY > 0.5
    : (ratioPoint?.[1] ?? 0.5) > 0.5;

  const handleSelectPoint = useCallback(
    (
      nodeIndex: number | null,
      ratio: [number, number],
      nextHitNodes?: UiNode[],
      viewportRatioY?: number,
    ) => {
      setSelectedNodeIdx(nodeIndex);
      setRatioPoint(ratio);
      setHitNodes(nextHitNodes ?? []);
      setSelectionViewportRatioY(
        typeof viewportRatioY === "number" && Number.isFinite(viewportRatioY)
          ? viewportRatioY
          : ratio[1],
      );
    },
    [],
  );

  const handleHostPackageDetected = useCallback(
    (pkg: string) => {
      if (!sessionEndpoint || !pkg) return;
      setHostPackageByEndpoint((prev) =>
        prev[sessionEndpoint] === pkg ? prev : { ...prev, [sessionEndpoint]: pkg },
      );
    },
    [sessionEndpoint],
  );

  const clearSelection = useCallback(() => {
    setSelectedNodeIdx(null);
    setRatioPoint(null);
    setSelectionViewportRatioY(0.5);
    setHitNodes([]);
  }, []);

  const handleSelectCandidateNode = useCallback(
    (node: UiNode) => {
      setSelectedNodeIdx(node.index);
      if (snapshot) {
        setRatioPoint(computeNodeRatio(node, snapshot.screen));
        setHitNodes((prev) =>
          prev.some((item) => item.index === node.index)
            ? prev
            : buildNodeLineage(snapshot.nodes, node, snapshot.screen),
        );
      }
    },
    [snapshot],
  );

  const handleExecuteOnDevice = useCallback(
    async (action: DeviceTapAction, opts: ExtendedTapActionDockOptions) => {
      if (!session || !liveSync || syncingRef.current) return;
      const targetNode = opts.targetNode !== undefined ? opts.targetNode : selectedNode;
      const targetRatioPoint =
        opts.targetRatioPoint !== undefined ? opts.targetRatioPoint : ratioPoint;
      syncingRef.current = true;
      setIsSyncing(true);
      const epoch = ++liveSyncEpochRef.current;
      if (liveSyncTimerRef.current) {
        clearTimeout(liveSyncTimerRef.current);
        liveSyncTimerRef.current = null;
      }
      try {
        const res = await executeTapActionOnDevice(session, action, {
          node: targetNode,
          snapshot,
          ratioPoint:
            targetRatioPoint ??
            (targetNode ? computeNodeRatio(targetNode, snapshot?.screen) : [0.5, 0.5]),
          inputText: opts.inputText,
          waitSec: opts.waitSec,
          swipeDir: opts.swipeDir,
          swipeSpan: opts.swipeSpan,
          gestureDir,
          packageName:
            opts.packageName ??
            targetNode?.packageName?.trim() ??
            snapshot?.window?.packageName?.trim() ??
            hostPackage,
          hostPackage,
        });
        if (liveSyncEpochRef.current !== epoch) return;
        if (!res.ok) {
          onNotice?.(res.message, "warn");
          return;
        }
        if ((action === "click" || action === "ocrClick") && snapshot) {
          pendingTaskClickRef.current = {
            isTaskEntry: isTaskEntryNode(targetNode),
            prevActivity: snapshot.window?.activity?.trim() ?? "",
            prevPkg: snapshot.window?.packageName?.trim() ?? "",
            prevSignature: snapshotTextSignature(snapshot),
            clickedAt: Date.now(),
          };
        } else if (action === "safeBack" || action === "crossReturn") {
          pendingTaskClickRef.current = null;
          setLandingBar({ visible: false, reason: "" });
        }
        if (!res.skipped && action !== "anchor") {
          // 留出动画与界面过渡时间再自动拉取下一帧画面与控件树。
          const settleMs = action === "launchApp" ? 1300 : action === "crossReturn" ? 900 : 700;
          liveSyncTimerRef.current = setTimeout(() => {
            liveSyncTimerRef.current = null;
            if (liveSyncEpochRef.current === epoch) {
              setRefreshSignal((v) => v + 1);
            }
          }, settleMs);
        }
      } finally {
        if (liveSyncEpochRef.current === epoch) {
          syncingRef.current = false;
          setIsSyncing(false);
        }
      }
    },
    [session, liveSync, selectedNode, snapshot, ratioPoint, gestureDir, hostPackage, onNotice],
  );

  const handleScreenPaneLayout = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0) {
      setPaneHeight((prev) => (Math.abs(prev - h) < 2 ? prev : h));
    }
  }, []);

  // 跨 App 时画面底部有手势条浮层，菜单贴底要给它让位；平时直接贴边。
  const currentPkg = snapshot?.window?.packageName?.trim() ?? "";
  const isCrossApp = Boolean(currentPkg && hostPackage && currentPkg !== hostPackage);

  const handleAddAction = (action: TapActionKind, opts?: ExtendedTapActionDockOptions) => {
    const targetNode = opts?.targetNode !== undefined ? opts.targetNode : selectedNode;
    const targetRatioPoint =
      opts?.targetRatioPoint !== undefined ? opts.targetRatioPoint : ratioPoint;

    if (action === "anchor" && targetNode) {
      const lbl = formatNodeLabel(targetNode);
      setAnchorText(lbl);
      const expr = buildSelectorExprForNode(targetNode, snapshot?.nodes ?? []);
      onInsertBlock(
        buildTapBlock({
          action: "anchor",
          node: targetNode,
          snapshot,
          anchorExpr: expr || lbl,
        }),
      );
      onNotice?.(`已将「${lbl}」设为返回锚点`, "success");
      clearSelection();
      return;
    }

    const waitSec = opts?.waitSec ?? 2;
    const onMissing = opts?.onMissing ?? "skip";
    const inputText = opts?.inputText ?? "";

    const resolvedWaitSec =
      action === "browse"
        ? Math.max(waitSec, 10)
        : action === "crossReturn"
          ? 10
          : action === "waitCountdown"
            ? waitSec >= 3
              ? waitSec
              : 15
            : action === "waitSec"
              ? Math.max(1, waitSec || 5)
              : waitSec;

    const block = buildTapBlock({
      action,
      node: targetNode,
      snapshot,
      ratioPoint:
        targetRatioPoint ??
        (targetNode ? computeNodeRatio(targetNode, snapshot?.screen) : [0.5, 0.5]),
      waitSec: resolvedWaitSec,
      inputText,
      onMissing,
      gestureDir,
      swipeDir: opts?.swipeDir,
      swipeSpan: opts?.swipeSpan,
      scrollWhileWait: opts?.scrollWhileWait,
      hostPackage,
      anchorExpr: anchorText,
    });
    onInsertBlock(block);
    const desc = describeBlockHuman({ id: "preview", ...block });
    onNotice?.(`已添加步骤：${desc.title}`, "success");
    clearSelection();
  };

  const handleLandingAction = (
    kind: "waitSec" | "waitCountdown" | "browseAndBack" | "safeBack",
  ) => {
    if (kind === "waitSec") {
      handleAddAction("waitSec", {
        waitSec: landingSec,
        onMissing: "skip",
        inputText: "",
      });
      return;
    }
    if (kind === "waitCountdown") {
      handleAddAction("waitCountdown", {
        waitSec: landingSec,
        onMissing: "skip",
        inputText: "",
        scrollWhileWait: true,
      });
      return;
    }
    if (kind === "browseAndBack") {
      const browseBlock = buildTapBlock({
        action: "browse",
        snapshot,
        waitSec: landingSec,
        hostPackage,
        anchorExpr: anchorText,
      });
      const backBlock = buildTapBlock({
        action: "safeBack",
        snapshot,
        hostPackage,
        anchorExpr: anchorText,
      });
      onInsertBlock(browseBlock);
      onInsertBlock(backBlock);
      onNotice?.(`已添加组合：轻滑浏览 ${landingSec}s 并安全返回`, "success");
      if (liveSync && session) {
        void handleExecuteOnDevice("safeBack", {
          waitSec: 1,
          onMissing: "skip",
          inputText: "",
        });
      }
      setLandingBar({ visible: false, reason: "" });
      return;
    }
    handleAddAction("safeBack", {
      waitSec: 1,
      onMissing: "skip",
      inputText: "",
    });
    if (liveSync && session) {
      void handleExecuteOnDevice("safeBack", {
        waitSec: 1,
        onMissing: "skip",
        inputText: "",
      });
    }
    setLandingBar({ visible: false, reason: "" });
  };

  // =========================================================================
  // LEFT PANE: Live Device Layout Box Canvas + Contextual Action Bar
  // =========================================================================
  const baseTopOffset = isCrossApp ? 74 : 40;
  const topOffset = baseTopOffset + (landingBar.visible ? 74 : 0);
  const bottomOffset = isCrossApp ? 40 : 6;
  const dockMaxHeight = Math.min(
    Math.round(paneHeight * 0.46),
    Math.max(180, paneHeight - topOffset - bottomOffset),
  );

  const screenPane = (
    <View style={[s.pane, isWide && s.leftPane]} onLayout={handleScreenPaneLayout}>
      <TapScreenCanvas
        session={session}
        snapshot={snapshot}
        onSnapshotChange={handleSnapshotChange}
        selectedNode={selectedNode}
        ratioPoint={ratioPoint}
        onSelectPoint={handleSelectPoint}
        onClearSelection={clearSelection}
        hostPackage={hostPackage}
        onHostPackageDetected={handleHostPackageDetected}
        gestureDir={gestureDir}
        onCrossReturn={() => handleAddAction("crossReturn")}
        dockAtTop={dockAtTop}
        liveSync={liveSync}
        onToggleLiveSync={handleToggleLiveSync}
        isSyncing={isSyncing}
        onOpenSteps={isWide ? undefined : () => setMobilePane("steps")}
        stepsCount={project.root.length}
        refreshSignal={refreshSignal}
        onOpenDevice={onOpenDevice}
        onNotice={onNotice}
      />

      {landingBar.visible ? (
        <View style={[s.landingBar, { top: baseTopOffset }]}>
          <View style={s.landingHeader}>
            <View style={s.landingTitleWrap}>
              <Feather name="zap" size={12} color={STUDIO_COLORS.accent} />
              <AppText style={s.landingTitle} numberOfLines={1}>
                落地页助手 · {landingBar.reason || "可插入等待/倒计时/安全返回"}
              </AppText>
            </View>
            <View style={s.landingRight}>
              {[5, 10, 15].map((sec) => {
                const active = landingSec === sec;
                return (
                  <Pressable
                    key={sec}
                    onPress={() => setLandingSec(sec)}
                    style={[s.landingSecChip, active && s.landingSecChipActive]}
                  >
                    <AppText style={[s.landingSecText, active && s.landingSecTextActive]}>
                      {sec}s
                    </AppText>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => setLandingBar({ visible: false, reason: "" })}
                accessibilityRole="button"
                accessibilityLabel="关闭落地页助手"
                hitSlop={6}
              >
                <Feather name="x" size={14} color={STUDIO_COLORS.textSecondary} />
              </Pressable>
            </View>
          </View>
          <View style={s.landingActions}>
            <Pressable
              onPress={() => handleLandingAction("waitCountdown")}
              style={({ pressed }) => [s.landingBtnPrimary, pressed && { opacity: 0.85 }]}
            >
              <AppText style={s.landingBtnPrimaryText}>等倒计时({landingSec}s)</AppText>
            </Pressable>
            <Pressable
              onPress={() => handleLandingAction("waitSec")}
              style={({ pressed }) => [s.landingBtn, pressed && { opacity: 0.85 }]}
            >
              <AppText style={s.landingBtnText}>等 {landingSec}s</AppText>
            </Pressable>
            <Pressable
              onPress={() => handleLandingAction("browseAndBack")}
              style={({ pressed }) => [s.landingBtn, pressed && { opacity: 0.85 }]}
            >
              <AppText style={s.landingBtnText}>轻滑浏览并返回</AppText>
            </Pressable>
            <Pressable
              onPress={() => handleLandingAction("safeBack")}
              style={({ pressed }) => [s.landingBtn, pressed && { opacity: 0.85 }]}
            >
              <AppText style={s.landingBtnText}>安全返回</AppText>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Contextual Action Bar — 选中后直接浮在画面上，不用往下滑 */}
      <TapActionDock
        selectedNode={selectedNode}
        ratioPoint={ratioPoint}
        gestureDir={gestureDir}
        onGestureDirChange={setGestureDir}
        dockAtTop={dockAtTop}
        bottomOffset={bottomOffset}
        topOffset={topOffset}
        maxHeight={dockMaxHeight}
        hitNodes={hitNodes}
        activeNodeIdx={selectedNode?.index}
        allNodes={snapshot?.nodes}
        snapshot={snapshot}
        session={session}
        hostPackage={hostPackage}
        liveSync={liveSync}
        onSelectCandidateNode={handleSelectCandidateNode}
        onInsertBlock={onInsertBlock}
        onExecuteOnDevice={handleExecuteOnDevice}
        onNotice={onNotice}
        onAddAction={handleAddAction}
        onClose={clearSelection}
      />
    </View>
  );

  // =========================================================================
  // RIGHT PANE: Guards + Collapsible AI Command Bar + Plain-Language Step List
  // =========================================================================
  const stepsPane = (
    <TapStepsPane
      project={project}
      guards={guards}
      anchorText={anchorText}
      prompt={prompt}
      rewriting={rewriting}
      canUndoAi={canUndoAi}
      lastAiDiff={lastAiDiff}
      onDismissAiDiff={onDismissAiDiff}
      onChangeGuards={onChangeGuards}
      onChangeProject={onChangeProject}
      onChangePrompt={onChangePrompt}
      onRewrite={onRewrite}
      onCancelRewrite={onCancelRewrite}
      onUndoAi={onUndoAi}
      deviceRunResult={deviceRunResult}
      session={session}
      code={code}
      onOpenAdvancedBlocks={onOpenAdvancedBlocks}
      onNotice={onNotice}
      isWide={isWide}
    />
  );

  if (isWide) {
    return (
      <View style={s.wideGrid}>
        {screenPane}
        {stepsPane}
      </View>
    );
  }

  return (
    <View style={s.narrowRoot}>
      <View style={mobilePane === "screen" ? s.narrowPaneVisible : s.narrowPaneHidden}>
        {screenPane}
      </View>
      <View style={mobilePane === "steps" ? s.narrowPaneVisible : s.narrowPaneHidden}>
        <View style={s.narrowStepsBar}>
          <Pressable
            onPress={() => setMobilePane("screen")}
            accessibilityRole="button"
            accessibilityLabel="返回点屏幕录步骤"
            style={({ pressed }) => [s.narrowBackBtn, pressed && { opacity: 0.8 }]}
          >
            <Feather name="arrow-left" size={12} color={STUDIO_COLORS.accent} />
            <AppText style={s.narrowBackText}>返回点屏幕</AppText>
          </Pressable>
          <AppText style={s.narrowStepsCount}>已录步骤（{project.root.length}）</AppText>
        </View>
        <View style={s.narrowStepsBody}>{stepsPane}</View>
      </View>
    </View>
  );
}
