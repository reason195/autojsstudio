import { Feather } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  useWindowDimensions,
} from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { LAYOUT, MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { TapStepsPane } from "@/components/studio/TapStepsPane";
import { tapStyles as s } from "@/components/studio/tap-record-styles";
import type { AiRewriteDiffState } from "@/hooks/use-project-library";
import type { Block, BlockType, DeviceRunResult, Project } from "@/lib/autojs/models";
import type { McpSession } from "@/lib/mcp/session";
import {
  canReadUiTree,
  findNodeAtPoint,
  readUiTree,
  UiTreeError,
  type UiNode,
  type UiSnapshot,
} from "@/lib/mcp/ui-tree";
import {
  buildSelectorExprForNode,
  buildTapBlock,
  computeNodeRatio,
  describeBlockHuman,
  formatNodeLabel,
  type GestureDirection,
  type OnMissingPolicy,
  type StudioGuards,
  type TapActionKind,
  type TapPickMode,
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
  canUndoAi: boolean;
  onUndoAi: () => void;
  lastAiDiff: AiRewriteDiffState | null;
  onDismissAiDiff: () => void;
  deviceRunResult: DeviceRunResult | null;
  onOpenDevice: () => void;
  onOpenAdvancedBlocks: () => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
};

const MISSING_OPTIONS: { key: OnMissingPolicy; label: string }[] = [
  { key: "skip", label: "找不到跳过" },
  { key: "retry", label: "等会重试" },
  { key: "pause", label: "暂停提醒" },
];

type LayoutBoxRect = {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  label: string;
};

const LayoutBoxesOverlay = memo(function LayoutBoxesOverlay({
  boxes,
  showLabels,
}: {
  boxes: LayoutBoxRect[];
  showLabels: boolean;
}) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {boxes.map((box) => (
        <View
          key={box.key}
          style={[
            s.layoutBox,
            { left: box.left, top: box.top, width: box.width, height: box.height },
          ]}
        >
          {showLabels ? (
            <AppText style={s.layoutBoxLabel} numberOfLines={1}>
              {box.label}
            </AppText>
          ) : null}
        </View>
      ))}
    </View>
  );
});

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
  canUndoAi,
  onUndoAi,
  lastAiDiff,
  onDismissAiDiff,
  deviceRunResult,
  onOpenDevice,
  onOpenAdvancedBlocks,
  onNotice,
}: TapRecordWorkspaceProps) {
  const { width, height: windowHeight } = useWindowDimensions();
  const isWide = width >= LAYOUT.wideBreakpoint;

  const [mobilePane, setMobilePane] = useState<"screen" | "steps">("screen");
  const [previewFill, setPreviewFill] = useState(true);
  const [pickMode, setPickMode] = useState<TapPickMode>("box");
  const [snapshot, setSnapshot] = useState<UiSnapshot | null>(null);
  const [loadingScreen, setLoadingScreen] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number | null>(null);
  const [ratioPoint, setRatioPoint] = useState<[number, number] | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // Preview sizing: fill the pane width (scrollable) by default, or fit the whole screen.
  // 画面尽量吃掉纵向空间：工具栏改为浮层后，画布高度按视口留出抬头/手势条/底栏的余量。
  const canvasHeight = Math.round(Math.min(Math.max(windowHeight - 258, 340), windowHeight * 0.71));

  const screenW = snapshot?.screen.width || 1080;
  const screenH = snapshot?.screen.height || 2340;
  const screenAspect = screenW / screenH;
  const imageRect = useMemo(() => {
    if (canvasSize.w <= 0 || canvasSize.h <= 0) return null;
    if (previewFill) return { x: 0, y: 0, w: canvasSize.w, h: canvasSize.h };
    const scale = Math.min(canvasSize.w / screenW, canvasSize.h / screenH);
    const w = screenW * scale;
    const h = screenH * scale;
    return { x: (canvasSize.w - w) / 2, y: (canvasSize.h - h) / 2, w, h };
  }, [canvasSize, previewFill, screenW, screenH]);

  const [hostPackage, setHostPackage] = useState<string>("");
  const [anchorText, setAnchorText] = useState<string>("");
  const [gestureDir, setGestureDir] = useState<GestureDirection>("right");
  const [waitSec, setWaitSec] = useState<number>(2);
  const [onMissing, setOnMissing] = useState<OnMissingPolicy>("skip");
  const [inputDraft, setInputDraft] = useState<string>("");

  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const sessionEndpoint = session?.endpoint ?? null;
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoadingScreen(false);
    setSnapshot(null);
    setSelectedNodeIdx(null);
    setRatioPoint(null);
    setScreenError(null);
    setCanvasSize({ w: 0, h: 0 });
    setHostPackage("");
  }, [sessionEndpoint]);

  const canCapture = useMemo(() => {
    if (!session) return false;
    const cap = canReadUiTree(session.tools);
    return cap.dump || cap.script;
  }, [session]);

  const handleCaptureScreen = useCallback(async () => {
    if (!session) {
      onOpenDevice();
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoadingScreen(true);
    setScreenError(null);
    try {
      const next = await readUiTree(session, {
        withScreenshot: true,
        visibleOnly: true,
        signal: ctrl.signal,
      });
      setSnapshot(next);
      setSelectedNodeIdx(null);
      setRatioPoint(null);
      const pkg = next.window?.packageName?.trim();
      if (pkg) {
        setHostPackage((prev) => (prev ? prev : pkg));
      }
      onNotice?.(`已刷新手机画面（识别到 ${next.nodes.length} 个布局框）`, "success");
    } catch (err) {
      if (ctrl.signal.aborted) return;
      const msg =
        err instanceof UiTreeError
          ? err.message
          : err instanceof Error
            ? err.message
            : "读取手机画面失败，请确认无障碍服务已开启。";
      setScreenError(msg);
      onNotice?.(msg, "error");
    } finally {
      if (abortRef.current === ctrl) {
        setLoadingScreen(false);
      }
    }
  }, [session, onOpenDevice, onNotice]);

  const currentPkg = snapshot?.window?.packageName?.trim() ?? "";
  const trimmedHostPkg = hostPackage.trim();
  const isCrossApp = Boolean(currentPkg && trimmedHostPkg && currentPkg !== trimmedHostPkg);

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

  const visibleInteractiveNodes = useMemo(() => {
    if (!snapshot) return [];
    const sw = snapshot.screen.width || 1080;
    const sh = snapshot.screen.height || 2400;
    const seen = new Set<string>();
    const picked: UiNode[] = [];
    for (const n of snapshot.nodes) {
      const w = n.bounds.right - n.bounds.left;
      const h = n.bounds.bottom - n.bounds.top;
      if (w < 12 || h < 12) continue;
      if (w >= sw * 0.96 && h >= sh * 0.92) continue;
      if (!(n.clickable || n.editable || n.text.trim() || n.desc.trim())) continue;
      // 同一块区域会被外层容器和子控件重复报告，按 bounds+文案去重，避免框叠在一起。
      const key = `${n.bounds.left},${n.bounds.top},${n.bounds.right},${n.bounds.bottom}|${n.text}|${n.desc}`;
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(n);
      if (picked.length >= 400) break;
    }
    return picked;
  }, [snapshot]);

  const layoutBoxRects = useMemo<LayoutBoxRect[]>(() => {
    if (!imageRect) return [];
    return visibleInteractiveNodes.map((node) => ({
      key: node.key,
      left: imageRect.x + (node.bounds.left / screenW) * imageRect.w,
      top: imageRect.y + (node.bounds.top / screenH) * imageRect.h,
      width: Math.max(18, ((node.bounds.right - node.bounds.left) / screenW) * imageRect.w),
      height: Math.max(18, ((node.bounds.bottom - node.bounds.top) / screenH) * imageRect.h),
      label: formatNodeLabel(node),
    }));
  }, [visibleInteractiveNodes, imageRect, screenW, screenH]);

  const selectedBoxRect = useMemo(() => {
    if (!selectedNode || !imageRect) return null;
    return {
      left: imageRect.x + (selectedNode.bounds.left / screenW) * imageRect.w,
      top: imageRect.y + (selectedNode.bounds.top / screenH) * imageRect.h,
      width: Math.max(
        18,
        ((selectedNode.bounds.right - selectedNode.bounds.left) / screenW) * imageRect.w,
      ),
      height: Math.max(
        18,
        ((selectedNode.bounds.bottom - selectedNode.bounds.top) / screenH) * imageRect.h,
      ),
    };
  }, [selectedNode, imageRect, screenW, screenH]);

  const handleCanvasLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (w > 0 && h > 0) setCanvasSize({ w, h });
  };

  const handleCanvasPress = (e: GestureResponderEvent) => {
    if (!snapshot || !imageRect) return;
    const { locationX, locationY } = e.nativeEvent;
    const rawX = (locationX - imageRect.x) / imageRect.w;
    const rawY = (locationY - imageRect.y) / imageRect.h;
    if (rawX < 0 || rawX > 1 || rawY < 0 || rawY > 1) return;
    const rx = Math.max(0.01, Math.min(0.99, Math.round(rawX * 1000) / 1000));
    const ry = Math.max(0.01, Math.min(0.99, Math.round(rawY * 1000) / 1000));
    setRatioPoint([rx, ry]);

    if (pickMode === "box" || pickMode === "ocr") {
      const devX = Math.round(rx * (snapshot.screen.width || 1080));
      const devY = Math.round(ry * (snapshot.screen.height || 2400));
      const hit = findNodeAtPoint(snapshot.nodes, devX, devY);
      setSelectedNodeIdx(hit ? hit.index : null);
    } else {
      setSelectedNodeIdx(null);
    }
  };

  const clearSelection = useCallback(() => {
    setSelectedNodeIdx(null);
    setRatioPoint(null);
  }, []);

  const handleAddAction = (action: TapActionKind) => {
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
      onNotice?.(`已将「${lbl}」设为防多退安全主页锚点`, "success");
      clearSelection();
      return;
    }

    const block = buildTapBlock({
      action,
      node: selectedNode,
      snapshot,
      ratioPoint:
        ratioPoint ??
        (selectedNode ? computeNodeRatio(selectedNode, snapshot?.screen) : [0.5, 0.5]),
      waitSec:
        action === "browse" ? Math.max(waitSec, 10) : action === "crossReturn" ? 10 : waitSec,
      inputText: inputDraft,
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
  const pickToolbar = (
    <View style={s.toolbarRow}>
      <View style={s.pickSegment}>
        {(
          [
            { key: "box", label: "框选控件" },
            { key: "ocr", label: "识字点" },
            { key: "ratio", label: "比例点" },
          ] as { key: TapPickMode; label: string }[]
        ).map((item) => {
          const active = pickMode === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setPickMode(item.key)}
              style={[s.pickSegBtn, active && s.pickSegBtnActive]}
            >
              <AppText style={[s.pickSegText, active && s.pickSegTextActive]}>{item.label}</AppText>
            </Pressable>
          );
        })}
      </View>

      {snapshot ? (
        <Pressable
          onPress={() => setPreviewFill((v) => !v)}
          style={({ pressed }) => [s.previewToggle, pressed && { opacity: 0.8 }]}
        >
          <Feather
            name={previewFill ? "minimize-2" : "maximize-2"}
            size={13}
            color={STUDIO_COLORS.accent}
          />
          <AppText style={s.previewToggleText}>{previewFill ? "适应" : "放大"}</AppText>
        </Pressable>
      ) : null}

      <StudioButton
        label={loadingScreen ? "读取中" : snapshot ? "刷新画面" : "获取画面"}
        variant={snapshot ? "secondary" : "primary"}
        size="sm"
        icon="refresh-cw"
        loading={loadingScreen}
        onPress={() => void handleCaptureScreen()}
      />
    </View>
  );

  const screenPane = (
    <View style={[s.pane, isWide && s.leftPane]}>
      {/* 有画面时工具栏浮在预览上方，把纵向空间全留给画面 */}
      {snapshot ? null : pickToolbar}

      {/* Cross-App Banner */}
      {isCrossApp ? (
        <View style={s.crossBanner}>
          <View style={s.crossBannerLeft}>
            <Feather name="external-link" size={14} color={STUDIO_COLORS.warn} />
            <AppText style={s.crossBannerText} numberOfLines={1}>
              已跳出主 App → 当前在 {currentPkg}
            </AppText>
          </View>
          <Pressable
            onPress={() => handleAddAction("crossReturn")}
            style={({ pressed }) => [s.crossQuickBtn, pressed && { opacity: 0.85 }]}
          >
            <AppText style={s.crossQuickBtnText}>横滑切回</AppText>
          </Pressable>
        </View>
      ) : null}

      {/* Device Screen Canvas */}
      <View style={s.canvasShell}>
        {snapshot ? (
          <>
            <ScrollView
              style={{ maxHeight: canvasHeight }}
              contentContainerStyle={previewFill ? undefined : { height: canvasHeight }}
              scrollEnabled={previewFill}
              nestedScrollEnabled
              showsVerticalScrollIndicator={previewFill}
            >
              <Pressable
                onPress={handleCanvasPress}
                onLayout={handleCanvasLayout}
                style={
                  previewFill
                    ? [s.canvasSurface, { aspectRatio: screenAspect }]
                    : [s.canvasSurface, { height: canvasHeight }]
                }
              >
                {snapshot.screenshot?.uri ? (
                  <Image
                    source={{ uri: snapshot.screenshot.uri }}
                    style={StyleSheet.absoluteFill}
                    resizeMode={previewFill ? "cover" : "contain"}
                  />
                ) : null}

                {/* Interactive Layout Boxes Overlay */}
                {imageRect ? (
                  <LayoutBoxesOverlay
                    boxes={layoutBoxRects}
                    showLabels={!snapshot.screenshot?.uri}
                  />
                ) : null}

                {/* Selected Layout Box Highlight */}
                {selectedBoxRect ? (
                  <View
                    pointerEvents="none"
                    style={[s.layoutBox, s.layoutBoxSelected, selectedBoxRect]}
                  />
                ) : null}

                {/* Ratio Tap Marker */}
                {ratioPoint && imageRect && pickMode !== "box" ? (
                  <View
                    pointerEvents="none"
                    style={[
                      s.ratioDot,
                      {
                        left: imageRect.x + ratioPoint[0] * imageRect.w - 10,
                        top: imageRect.y + ratioPoint[1] * imageRect.h - 10,
                      },
                    ]}
                  />
                ) : null}
              </Pressable>
            </ScrollView>

            {/* Floating pick toolbar — 悬在画面上方，不占纵向空间 */}
            <View style={s.canvasOverlayBar} pointerEvents="box-none">
              {pickToolbar}
            </View>

            {/* Bottom Navigation Gesture Bar (floating over the canvas, so it never eats preview height) */}
            <Pressable
              onPress={() => handleAddAction("crossReturn")}
              style={({ pressed }) => [s.gestureBar, pressed && s.gestureBarPressed]}
            >
              <View style={s.gestureBarPill} />
              <AppText style={s.gestureBarText}>
                底部手势条{gestureDir === "left" ? "向左" : "向右"}横滑 → 切回原 App
              </AppText>
            </Pressable>
          </>
        ) : (
          <View style={s.emptyCanvas}>
            <View style={s.emptyIconWrap}>
              <Feather name="smartphone" size={26} color={STUDIO_COLORS.accent} />
            </View>
            <AppText style={s.emptyTitle}>
              {session ? "点右上角「获取画面」开始点选" : "先连接你的手机"}
            </AppText>
            <AppText style={s.emptyDesc}>
              {screenError
                ? screenError
                : session
                  ? canCapture
                    ? "读取到手机布局框后，点一下你想操作的按钮，就能自动生成白话步骤。"
                    : "当前连接的设备未开放界面读取工具，请在「连接手机」检查 Bridge 配置。"
                  : "连上手机上的 AutoJs6 后，这里会显示实时布局框，点哪里就自动生成哪一步，不用写代码。"}
            </AppText>
            <StudioButton
              label={session ? "立即获取手机画面" : "去连接手机"}
              variant="primary"
              size="sm"
              icon={session ? "refresh-cw" : "link"}
              onPress={session ? () => void handleCaptureScreen() : onOpenDevice}
            />
          </View>
        )}
      </View>

      {/* Contextual Action Bar — 选中后直接浮在画面上，不用往下滑 */}
      {selectedNode || ratioPoint ? (
        <View style={[s.actionDock, dockAtTop ? s.actionDockTop : s.actionDockBottom]}>
          <ScrollView
            style={{ maxHeight: Math.round(canvasHeight * 0.66) }}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            <View style={s.actionDockHead}>
              <AppText style={s.actionDockTitle} numberOfLines={1}>
                {selectedNode
                  ? `已选「${formatNodeLabel(selectedNode)}」，要做什么？`
                  : `已选屏幕位置 (${Math.round((ratioPoint?.[0] ?? 0) * 100)}%, ${Math.round((ratioPoint?.[1] ?? 0) * 100)}%)`}
              </AppText>

              <View style={s.actionDockHeadRight}>
                <View style={s.dirToggle}>
                  <Pressable
                    onPress={() => setGestureDir("right")}
                    style={[s.dirBtn, gestureDir === "right" && s.dirBtnActive]}
                  >
                    <AppText style={[s.dirText, gestureDir === "right" && s.dirTextActive]}>
                      右滑切回
                    </AppText>
                  </Pressable>
                  <Pressable
                    onPress={() => setGestureDir("left")}
                    style={[s.dirBtn, gestureDir === "left" && s.dirBtnActive]}
                  >
                    <AppText style={[s.dirText, gestureDir === "left" && s.dirTextActive]}>
                      左滑切回
                    </AppText>
                  </Pressable>
                </View>
                <Pressable
                  onPress={clearSelection}
                  accessibilityRole="button"
                  accessibilityLabel="关闭操作菜单"
                  style={s.dockCloseBtn}
                >
                  <Feather name="x" size={16} color={STUDIO_COLORS.textSecondary} />
                </Pressable>
              </View>
            </View>

            {selectedNode?.editable ? (
              <AppTextInput
                value={inputDraft}
                onChangeText={setInputDraft}
                placeholder="输入要填写的文字内容…"
                placeholderTextColor={STUDIO_COLORS.textMuted}
                style={s.inlineInput}
              />
            ) : null}

            <View style={s.actionButtonsRow}>
              <StudioButton
                label="点一下它"
                variant="primary"
                size="sm"
                icon="mouse-pointer"
                disabled={!selectedNode && !ratioPoint}
                onPress={() => handleAddAction("click")}
              />
              <StudioButton
                label="识字/比例点"
                variant="secondary"
                size="sm"
                icon="crosshair"
                disabled={!selectedNode && !ratioPoint}
                onPress={() => handleAddAction("ocrClick")}
              />
              <StudioButton
                label="逛一会领豆"
                variant="secondary"
                size="sm"
                icon="clock"
                onPress={() => handleAddAction("browse")}
              />
              <StudioButton
                label="横滑切回App"
                variant="secondary"
                size="sm"
                icon="corner-up-left"
                onPress={() => handleAddAction("crossReturn")}
              />
              <StudioButton
                label="安全返回"
                variant="ghost"
                size="sm"
                icon="arrow-left"
                onPress={() => handleAddAction("safeBack")}
              />
              {selectedNode?.editable ? (
                <StudioButton
                  label="填入文字"
                  variant="primary"
                  size="sm"
                  icon="type"
                  onPress={() => handleAddAction("inputText")}
                />
              ) : null}
              {selectedNode ? (
                <StudioButton
                  label="设为安全主页"
                  variant="ghost"
                  size="sm"
                  icon="anchor"
                  onPress={() => handleAddAction("anchor")}
                />
              ) : null}
            </View>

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
          </ScrollView>
        </View>
      ) : (
        <View style={s.actionHint}>
          <Feather name="mouse-pointer" size={13} color={STUDIO_COLORS.textMuted} />
          <AppText style={s.actionHintText}>
            点画面里任意绿框选中控件，操作菜单才会出现在这里
          </AppText>
        </View>
      )}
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
      onUndoAi={onUndoAi}
      deviceRunResult={deviceRunResult}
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
            size={14}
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
            size={14}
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
