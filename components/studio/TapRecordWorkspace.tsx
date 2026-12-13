import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";

import { TapActionDock, type TapActionDockOptions } from "@/components/studio/TapActionDock";
import { TapScreenCanvas } from "@/components/studio/TapScreenCanvas";
import { TapStepsPane } from "@/components/studio/TapStepsPane";
import { tapStyles as s } from "@/components/studio/tap-record-styles";
import { AppText } from "@/components/ui/app-text";
import { LAYOUT, STUDIO_COLORS } from "@/constants/studio-theme";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import type { Block, BlockType, DeviceRunResult, Project } from "@/lib/autojs/models";
import {
  executeTapActionOnDevice,
  type DeviceTapAction,
} from "@/lib/mcp/device-actions";
import type { McpSession } from "@/lib/mcp/session";
import type { UiNode, UiSnapshot } from "@/lib/mcp/ui-tree";
import {
  buildSelectorExprForNode,
  buildTapBlock,
  computeNodeRatio,
  describeBlockHuman,
  formatNodeLabel,
  type GestureDirection,
  type StudioGuards,
  type TapActionKind,
} from "@/lib/studio/tap-builder";

export type TapRecordWorkspaceProps = {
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
  const { width } = useWindowDimensions();
  const isWide = width >= LAYOUT.wideBreakpoint;

  const [mobilePane, setMobilePane] = useState<"screen" | "steps">("screen");
  const [snapshot, setSnapshot] = useState<UiSnapshot | null>(null);
  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number | null>(null);
  const [ratioPoint, setRatioPoint] = useState<[number, number] | null>(null);
  const [hitNodes, setHitNodes] = useState<UiNode[]>([]);
  const [paneHeight, setPaneHeight] = useState<number>(520);
  const [internalLiveSync, setInternalLiveSync] = useState<boolean>(true);
  const [refreshSignal, setRefreshSignal] = useState<number>(0);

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
  useEffect(() => {
    return () => {
      liveSyncEpochRef.current += 1;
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

  const sessionEndpoint = session?.endpoint ?? null;
  const hostPackage = sessionEndpoint ? (hostPackageByEndpoint[sessionEndpoint] ?? "") : "";

  const selectedNode: UiNode | null = useMemo(() => {
    if (!snapshot || selectedNodeIdx === null) return null;
    return snapshot.nodes[selectedNodeIdx] ?? null;
  }, [snapshot, selectedNodeIdx]);

  // 选中后弹出的操作菜单浮在画面上：节点偏上就贴底，偏下就贴顶，始终避让选中框。
  const selectionRatioY = snapshot
    ? ((selectedNode?.bounds.top ?? 0) + (selectedNode?.bounds.bottom ?? 0)) /
      2 /
      (snapshot.screen.height || 2340)
    : 0.5;
  const dockAtTop = selectedNode ? selectionRatioY > 0.5 : (ratioPoint?.[1] ?? 0.5) > 0.5;

  const handleSelectPoint = useCallback(
    (nodeIndex: number | null, ratio: [number, number], nextHitNodes?: UiNode[]) => {
      setSelectedNodeIdx(nodeIndex);
      setRatioPoint(ratio);
      setHitNodes(nextHitNodes ?? []);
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
    setHitNodes([]);
  }, []);

  const handleSelectCandidateNode = useCallback((node: UiNode) => {
    setSelectedNodeIdx(node.index);
  }, []);

  const handleExecuteOnDevice = useCallback(
    async (action: DeviceTapAction, opts: TapActionDockOptions) => {
      if (!session || !liveSync) return;
      const epoch = ++liveSyncEpochRef.current;
      if (liveSyncTimerRef.current) {
        clearTimeout(liveSyncTimerRef.current);
        liveSyncTimerRef.current = null;
      }
      const res = await executeTapActionOnDevice(session, action, {
        node: selectedNode,
        snapshot,
        ratioPoint:
          ratioPoint ??
          (selectedNode ? computeNodeRatio(selectedNode, snapshot?.screen) : [0.5, 0.5]),
        inputText: opts.inputText,
        waitSec: opts.waitSec,
        swipeDir: opts.swipeDir,
        gestureDir,
        packageName:
          opts.packageName ??
          selectedNode?.packageName?.trim() ??
          snapshot?.window?.packageName?.trim() ??
          hostPackage,
        hostPackage,
      });
      if (liveSyncEpochRef.current !== epoch) return;
      if (!res.ok) {
        onNotice?.(res.message, "warn");
        return;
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

  const handleAddAction = (action: TapActionKind, opts?: TapActionDockOptions) => {
    if (action === "anchor" && selectedNode) {
      const lbl = formatNodeLabel(selectedNode);
      setAnchorText(lbl);
      const expr = buildSelectorExprForNode(selectedNode, snapshot?.nodes ?? []);
      onInsertBlock(
        buildTapBlock({
          action: "anchor",
          node: selectedNode,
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

    const block = buildTapBlock({
      action,
      node: selectedNode,
      snapshot,
      ratioPoint:
        ratioPoint ??
        (selectedNode ? computeNodeRatio(selectedNode, snapshot?.screen) : [0.5, 0.5]),
      waitSec:
        action === "browse" ? Math.max(waitSec, 10) : action === "crossReturn" ? 10 : waitSec,
      inputText,
      onMissing,
      gestureDir,
      hostPackage,
      anchorExpr: anchorText,
    });
    onInsertBlock(block);
    const desc = describeBlockHuman({ id: "preview", ...block });
    onNotice?.(`已添加步骤：${desc.title}`, "success");
    clearSelection();
  };

  // =========================================================================
  // LEFT PANE: Live Device Layout Box Canvas + Contextual Action Bar
  // =========================================================================
  const screenPane = (
    <View style={[s.pane, isWide && s.leftPane]} onLayout={handleScreenPaneLayout}>
      <TapScreenCanvas
        session={session}
        snapshot={snapshot}
        onSnapshotChange={setSnapshot}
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
        refreshSignal={refreshSignal}
        onOpenDevice={onOpenDevice}
        onNotice={onNotice}
      />

      {/* Contextual Action Bar — 选中后直接浮在画面上，不用往下滑 */}
      <TapActionDock
        selectedNode={selectedNode}
        ratioPoint={ratioPoint}
        gestureDir={gestureDir}
        onGestureDirChange={setGestureDir}
        dockAtTop={dockAtTop}
        bottomOffset={isCrossApp ? 40 : 6}
        topOffset={isCrossApp ? 82 : 44}
        maxHeight={Math.round(paneHeight * 0.62)}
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
      <View style={s.mobileSwitch}>
        <Pressable
          onPress={() => setMobilePane("screen")}
          style={[s.mobileSwitchBtn, mobilePane === "screen" && s.mobileSwitchBtnActive]}
        >
          <Feather
            name="smartphone"
            size={12}
            color={mobilePane === "screen" ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
          />
          <AppText
            style={[s.mobileSwitchText, mobilePane === "screen" && s.mobileSwitchTextActive]}
          >
            点屏幕录步骤
          </AppText>
        </Pressable>
        <Pressable
          onPress={() => setMobilePane("steps")}
          style={[s.mobileSwitchBtn, mobilePane === "steps" && s.mobileSwitchBtnActive]}
        >
          <Feather
            name="list"
            size={12}
            color={mobilePane === "steps" ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
          />
          <AppText style={[s.mobileSwitchText, mobilePane === "steps" && s.mobileSwitchTextActive]}>
            已录步骤（{project.root.length}）
          </AppText>
        </Pressable>
      </View>

      {mobilePane === "screen" ? screenPane : stepsPane}
    </View>
  );
}
