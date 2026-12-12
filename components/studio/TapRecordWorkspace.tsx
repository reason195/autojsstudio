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
  deleteBlockAtPath,
  duplicateBlockAtPath,
  moveBlockAtPath,
} from "@/lib/studio/block-editor";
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

const QUICK_AI_PROMPTS = [
  "每一步多等 2 秒防卡顿",
  "在末尾加一步自动关闭弹窗",
  "循环浏览 15 秒并检测 +1京豆",
];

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

  const [aiExpanded, setAiExpanded] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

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
  const activeDiff = lastAiDiff && lastAiDiff.projectId === project.id ? lastAiDiff : null;

  const stepsPane = (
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

const s = StyleSheet.create({
  wideGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.lg,
  },
  narrowRoot: {
    gap: SPACE.md,
  },
  pane: {
    gap: SPACE.sm + 2,
    minWidth: 0,
  },
  leftPane: {
    flex: 1.05,
  },
  rightPane: {
    flex: 0.95,
  },
  mobileSwitch: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 3,
    gap: 3,
  },
  mobileSwitchBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minHeight: 28,
    borderRadius: RADIUS.sm,
  },
  mobileSwitchBtnActive: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  mobileSwitchText: {
    fontSize: 12,
    fontWeight: "600",
    color: STUDIO_COLORS.textSecondary,
  },
  mobileSwitchTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  toolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  pickSegment: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 3,
    gap: 2,
  },
  pickSegBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  pickSegBtnActive: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  pickSegText: {
    ...TYPO.caption,
    fontWeight: "600",
    color: STUDIO_COLORS.textSecondary,
  },
  previewToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.surface,
  },
  previewToggleText: {
    ...TYPO.caption,
    fontWeight: "600",
    color: STUDIO_COLORS.accent,
  },
  pickSegTextActive: {
    color: STUDIO_COLORS.accent,
  },
  crossBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.warnSoft,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.warnBorder,
  },
  crossBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  crossBannerText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.warn,
    fontWeight: "700",
    flex: 1,
  },
  crossQuickBtn: {
    backgroundColor: STUDIO_COLORS.warn,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  crossQuickBtnText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.onAccent,
    fontWeight: "700",
  },
  canvasShell: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.lg,
    overflow: "hidden",
    minHeight: 300,
  },
  canvasSurface: {
    width: "100%",
    backgroundColor: STUDIO_COLORS.codeBg,
    position: "relative",
    overflow: "hidden",
  },
  canvasOverlayBar: {
    position: "absolute",
    top: SPACE.sm,
    left: SPACE.sm,
    right: SPACE.sm,
    padding: 5,
    borderRadius: RADIUS.md,
    backgroundColor: "rgba(10, 13, 12, 0.82)",
  },
  layoutBox: {
    position: "absolute",
    borderWidth: 1.5,
    borderStyle: "solid",
    borderColor: "rgba(0, 230, 118, 0.95)",
    backgroundColor: "transparent",
    borderRadius: 1,
    paddingHorizontal: 4,
    justifyContent: "center",
    alignItems: "center",
  },
  layoutBoxSelected: {
    borderWidth: 3,
    borderColor: STUDIO_COLORS.accent,
    backgroundColor: "rgba(198, 243, 106, 0.2)",
    borderRadius: 3,
    zIndex: 5,
  },
  layoutBoxLabel: {
    fontSize: 10,
    color: STUDIO_COLORS.text,
    fontWeight: "600",
  },
  ratioDot: {
    position: "absolute",
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: STUDIO_COLORS.warn,
    backgroundColor: STUDIO_COLORS.warnSoft,
    zIndex: 10,
  },
  gestureBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: 8,
    paddingHorizontal: SPACE.md,
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(10, 13, 12, 0.82)",
    borderTopWidth: 1,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
  },
  gestureBarPressed: {
    backgroundColor: "rgba(24, 30, 28, 0.92)",
  },
  gestureBarPill: {
    width: 86,
    height: 4,
    borderRadius: 2,
    backgroundColor: STUDIO_COLORS.accent,
  },
  gestureBarText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    fontWeight: "600",
  },
  emptyCanvas: {
    padding: SPACE.xl,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.sm + 2,
    minHeight: 280,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: STUDIO_COLORS.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    ...TYPO.cardTitle,
    color: STUDIO_COLORS.text,
    textAlign: "center",
  },
  emptyDesc: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 18,
    maxWidth: 320,
  },
  actionDock: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 20,
    backgroundColor: "rgba(13, 17, 16, 0.94)",
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    padding: SPACE.md,
    gap: SPACE.sm + 2,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  actionDockTop: {
    top: 62,
  },
  actionDockBottom: {
    bottom: 42,
  },
  actionHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderStyle: "dashed",
    backgroundColor: "transparent",
  },
  actionHintText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
    flexShrink: 1,
  },
  actionDockHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  actionDockTitle: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
    flex: 1,
  },
  actionDockHeadRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dockCloseBtn: {
    padding: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.bg,
  },
  dirToggle: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.bg,
    borderRadius: RADIUS.sm,
    padding: 2,
    gap: 2,
  },
  dirBtn: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  dirBtnActive: {
    backgroundColor: STUDIO_COLORS.warnSoft,
  },
  dirText: {
    fontSize: 10,
    fontWeight: "600",
    color: STUDIO_COLORS.textMuted,
  },
  dirTextActive: {
    color: STUDIO_COLORS.warn,
  },
  inlineInput: {
    backgroundColor: STUDIO_COLORS.bg,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  actionButtonsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  policyRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  policyLabel: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  stepBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnText: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  stepVal: {
    ...TYPO.caption,
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
    minWidth: 24,
    textAlign: "center",
    fontFamily: MONO_FONT,
  },
  missingRow: {
    flexDirection: "row",
    gap: 4,
  },
  missingChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.bg,
  },
  missingChipActive: {
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  missingText: {
    fontSize: 10,
    fontWeight: "600",
    color: STUDIO_COLORS.textMuted,
  },
  missingTextActive: {
    color: STUDIO_COLORS.accent,
  },
  guardBox: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  guardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  guardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  guardTitle: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  anchorHint: {
    ...TYPO.caption,
    color: STUDIO_COLORS.cyan,
    maxWidth: 160,
  },
  guardChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  guardChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.bg,
  },
  guardChipOn: {
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  guardChipCyan: {
    backgroundColor: STUDIO_COLORS.cyanSoft,
  },
  guardChipText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
    fontWeight: "600",
  },
  guardChipTextOn: {
    color: STUDIO_COLORS.accent,
  },
  guardChipTextCyan: {
    color: STUDIO_COLORS.cyan,
  },
  aiBar: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
  },
  aiBarExpanded: {
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderAccent,
    paddingVertical: SPACE.md,
  },
  aiBarCollapsed: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  aiBarCollapsedLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  aiPlaceholder: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    flex: 1,
  },
  aiPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  aiPillText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  aiExpandedBody: {
    gap: SPACE.sm,
  },
  aiExpandedHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  aiExpandedTitle: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  aiCollapseText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  aiQuickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  aiQuickChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  aiQuickChipText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  aiInput: {
    minHeight: 68,
    backgroundColor: STUDIO_COLORS.bg,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    color: STUDIO_COLORS.text,
    textAlignVertical: "top",
    ...TYPO.body,
  },
  aiFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  aiFootHint: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  diffToast: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  diffToastText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  diffToastActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
  },
  diffUndoText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.text,
    textDecorationLine: "underline",
  },
  stepsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  stepsHeaderTitle: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  advLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  advLinkText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  stepsScroll: {
    maxHeight: 420,
  },
  stepsList: {
    gap: SPACE.sm,
    paddingBottom: SPACE.sm,
  },
  emptySteps: {
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    backgroundColor: STUDIO_COLORS.surface,
    alignItems: "center",
  },
  emptyStepsText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    textAlign: "center",
  },
  stepCard: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 11,
    gap: SPACE.sm,
  },
  stepCardSelected: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm + 2,
  },
  stepIndex: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  stepIndexText: {
    fontSize: 11,
    fontWeight: "700",
    fontFamily: MONO_FONT,
  },
  stepTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  stepTitle: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
  },
  stepSub: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  stepTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.bg,
  },
  stepTagText: {
    fontSize: 10,
    fontWeight: "700",
  },
  stepActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  stepActionsLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  runBanner: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.md,
    borderLeftWidth: 3,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    gap: 2,
  },
  runBannerTitle: {
    ...TYPO.caption,
    fontWeight: "700",
  },
  runBannerText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
});
