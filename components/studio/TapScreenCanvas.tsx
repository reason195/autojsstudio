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
} from "react-native";

import { tapStyles as s } from "@/components/studio/tap-record-styles";
import { AppText } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { STUDIO_COLORS } from "@/constants/studio-theme";
import type { McpSession } from "@/lib/mcp/session";
import {
  canReadUiTree,
  findNodeAtPoint,
  findNodesAtPoint,
  readUiTree,
  UiTreeError,
  type UiNode,
  type UiSnapshot,
} from "@/lib/mcp/ui-tree";
import { formatNodeLabel, type GestureDirection, type TapPickMode } from "@/lib/studio/tap-builder";

export type TapScreenCanvasProps = {
  session: McpSession | null;
  snapshot: UiSnapshot | null;
  onSnapshotChange: (next: UiSnapshot | null) => void;
  selectedNode: UiNode | null;
  ratioPoint: [number, number] | null;
  onSelectPoint: (
    nodeIndex: number | null,
    ratio: [number, number],
    hitNodes?: UiNode[],
  ) => void;
  onClearSelection: () => void;
  hostPackage: string;
  onHostPackageDetected: (pkg: string) => void;
  gestureDir: GestureDirection;
  onCrossReturn: () => void;
  /** @deprecated 画布已通过 flex:1 + onLayout 自适应容器尺寸，保留仅作向后兼容。 */
  canvasHeight?: number;
  dockAtTop?: boolean;
  liveSync?: boolean;
  onToggleLiveSync?: (next: boolean) => void;
  isSyncing?: boolean;
  onOpenSteps?: () => void;
  stepsCount?: number;
  /** 外部触发的自动刷新信号（liveSync 真机执行完成后递增触发）。 */
  refreshSignal?: number;
  onOpenDevice: () => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
};

type LayoutBoxRect = {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  label: string;
};

const ZOOM_FACTOR = 1.8;
const DRAG_TAP_COOLDOWN_MS = 150;

const PICK_MODE_OPTIONS: { key: TapPickMode; label: string }[] = [
  { key: "box", label: "框选" },
  { key: "ocr", label: "OCR" },
  { key: "ratio", label: "坐标" },
];

function resolveSurfacePoint(
  e: GestureResponderEvent,
): { locX: number; locY: number } | null {
  const ne = e.nativeEvent as unknown as {
    locationX?: number;
    locationY?: number;
    offsetX?: number;
    offsetY?: number;
    clientX?: number;
    clientY?: number;
    changedTouches?: { clientX?: number; clientY?: number }[];
  };

  if (
    typeof ne.locationX === "number" &&
    Number.isFinite(ne.locationX) &&
    typeof ne.locationY === "number" &&
    Number.isFinite(ne.locationY)
  ) {
    return { locX: ne.locationX, locY: ne.locationY };
  }

  const target = e.currentTarget as unknown as {
    getBoundingClientRect?: () => { left: number; top: number };
  } | null;
  const touch = ne.changedTouches?.[0];
  const clientX =
    typeof ne.clientX === "number" && Number.isFinite(ne.clientX)
      ? ne.clientX
      : touch?.clientX;
  const clientY =
    typeof ne.clientY === "number" && Number.isFinite(ne.clientY)
      ? ne.clientY
      : touch?.clientY;

  if (
    target?.getBoundingClientRect &&
    typeof clientX === "number" &&
    Number.isFinite(clientX) &&
    typeof clientY === "number" &&
    Number.isFinite(clientY)
  ) {
    const rect = target.getBoundingClientRect();
    const locX = clientX - rect.left;
    const locY = clientY - rect.top;
    if (Number.isFinite(locX) && Number.isFinite(locY)) {
      return { locX, locY };
    }
  }

  if (
    typeof ne.offsetX === "number" &&
    Number.isFinite(ne.offsetX) &&
    typeof ne.offsetY === "number" &&
    Number.isFinite(ne.offsetY)
  ) {
    return { locX: ne.offsetX, locY: ne.offsetY };
  }

  return null;
}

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
            showLabels && s.layoutBoxNoShot,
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

export const TapScreenCanvas = memo(function TapScreenCanvas({
  session,
  snapshot,
  onSnapshotChange,
  selectedNode,
  ratioPoint,
  onSelectPoint,
  onClearSelection,
  hostPackage,
  onHostPackageDetected,
  gestureDir,
  onCrossReturn,
  liveSync,
  onToggleLiveSync,
  isSyncing = false,
  onOpenSteps,
  stepsCount = 0,
  refreshSignal,
  onOpenDevice,
  onNotice,
}: TapScreenCanvasProps) {
  const [isZoomed, setIsZoomed] = useState(false);
  const [internalLiveSync, setInternalLiveSync] = useState(true);
  const [pickMode, setPickMode] = useState<TapPickMode>("box");
  const [loadingScreen, setLoadingScreen] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [shellSize, setShellSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const isDraggingRef = useRef(false);
  const lastDragEndAtRef = useRef(0);
  const handleScrollBeginDrag = useCallback(() => {
    isDraggingRef.current = true;
  }, []);
  const handleScrollEndDrag = useCallback(() => {
    isDraggingRef.current = false;
    lastDragEndAtRef.current = Date.now();
  }, []);

  const effectiveLiveSync = liveSync ?? internalLiveSync;
  const handleToggleLiveSync = useCallback(() => {
    const next = !effectiveLiveSync;
    if (liveSync === undefined) {
      setInternalLiveSync(next);
    }
    onToggleLiveSync?.(next);
  }, [effectiveLiveSync, liveSync, onToggleLiveSync]);

  const abortRef = useRef<AbortController | null>(null);
  const captureSeqRef = useRef(0);
  useEffect(() => () => abortRef.current?.abort(), []);

  const sessionEndpoint = session?.endpoint ?? null;
  // 切换设备才清空画面。注意本组件在窄屏切页时会卸载重挂，
  // 挂载那一次不能把父组件里已有的 snapshot 抹掉。
  const lastSessionEndpointRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (lastSessionEndpointRef.current === sessionEndpoint) return;
    const isFirstMount = lastSessionEndpointRef.current === undefined;
    lastSessionEndpointRef.current = sessionEndpoint;
    if (isFirstMount) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setLoadingScreen(false);
    setScreenError(null);
    setIsZoomed(false);
    onSnapshotChange(null);
    onClearSelection();
  }, [sessionEndpoint, onSnapshotChange, onClearSelection]);

  const screenW = snapshot?.screen.width || 1080;
  const screenH = snapshot?.screen.height || 2340;

  // 默认 1x Fit-Max：按容器实际宽高比例最大化贴合可用区域，零黑边且 1:1 严格对齐；
  // 开启 1.8x 放大后等比放大表面尺寸，激活双向滚动以细看微小控件。
  const surfaceSize = useMemo(() => {
    if (shellSize.w <= 0 || shellSize.h <= 0) return null;
    const scale = Math.min(shellSize.w / screenW, shellSize.h / screenH);
    const fitW = Math.max(1, Math.floor(screenW * scale));
    const fitH = Math.max(1, Math.floor(screenH * scale));
    if (!isZoomed) return { w: fitW, h: fitH };
    return {
      w: Math.round(fitW * ZOOM_FACTOR),
      h: Math.round(fitH * ZOOM_FACTOR),
    };
  }, [shellSize.w, shellSize.h, screenW, screenH, isZoomed]);

  const imageRect = useMemo(() => {
    if (!surfaceSize) return null;
    return { x: 0, y: 0, w: surfaceSize.w, h: surfaceSize.h };
  }, [surfaceSize]);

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
    const reqSeq = ++captureSeqRef.current;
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
      if (ctrl.signal.aborted || captureSeqRef.current !== reqSeq) return;
      onSnapshotChange(next);
      onClearSelection();
      const pkg = next.window?.packageName?.trim();
      if (pkg && !hostPackage.trim()) {
        onHostPackageDetected(pkg);
      }
      onNotice?.(`已刷新画面（${next.nodes.length} 个控件）`, "success");
    } catch (err) {
      if (ctrl.signal.aborted || captureSeqRef.current !== reqSeq) return;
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
  }, [
    session,
    hostPackage,
    onOpenDevice,
    onSnapshotChange,
    onClearSelection,
    onHostPackageDetected,
    onNotice,
  ]);

  const lastRefreshSignalRef = useRef<number | undefined>(refreshSignal);
  useEffect(() => {
    if (refreshSignal === undefined) return;
    if (lastRefreshSignalRef.current === refreshSignal) return;
    lastRefreshSignalRef.current = refreshSignal;
    if (refreshSignal > 0 && session) {
      void handleCaptureScreen();
    }
  }, [refreshSignal, session, handleCaptureScreen]);

  const currentPkg = snapshot?.window?.packageName?.trim() ?? "";
  const trimmedHostPkg = hostPackage.trim();
  const isCrossApp = Boolean(currentPkg && trimmedHostPkg && currentPkg !== trimmedHostPkg);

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
      width: Math.max(12, ((node.bounds.right - node.bounds.left) / screenW) * imageRect.w),
      height: Math.max(12, ((node.bounds.bottom - node.bounds.top) / screenH) * imageRect.h),
      label: formatNodeLabel(node),
    }));
  }, [visibleInteractiveNodes, imageRect, screenW, screenH]);

  const selectedBoxRect = useMemo(() => {
    if (!selectedNode || !imageRect) return null;
    return {
      left: imageRect.x + (selectedNode.bounds.left / screenW) * imageRect.w,
      top: imageRect.y + (selectedNode.bounds.top / screenH) * imageRect.h,
      width: Math.max(
        14,
        ((selectedNode.bounds.right - selectedNode.bounds.left) / screenW) * imageRect.w,
      ),
      height: Math.max(
        14,
        ((selectedNode.bounds.bottom - selectedNode.bounds.top) / screenH) * imageRect.h,
      ),
    };
  }, [selectedNode, imageRect, screenW, screenH]);

  const handleShellLayout = useCallback((e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (w > 0 && h > 0) {
      setShellSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    }
  }, []);

  const handleSurfacePress = useCallback(
    (e: GestureResponderEvent) => {
      e.stopPropagation?.();
      if (isDraggingRef.current || Date.now() - lastDragEndAtRef.current < DRAG_TAP_COOLDOWN_MS) {
        return;
      }
      if (!snapshot || !imageRect) return;
      const point = resolveSurfacePoint(e);
      if (!point || !Number.isFinite(point.locX) || !Number.isFinite(point.locY)) {
        return;
      }
      const rawX = (point.locX - imageRect.x) / imageRect.w;
      const rawY = (point.locY - imageRect.y) / imageRect.h;
      if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return;
      if (rawX < 0 || rawX > 1 || rawY < 0 || rawY > 1) {
        onClearSelection();
        return;
      }
      const rx = Math.max(0.01, Math.min(0.99, Math.round(rawX * 1000) / 1000));
      const ry = Math.max(0.01, Math.min(0.99, Math.round(rawY * 1000) / 1000));
      if (!Number.isFinite(rx) || !Number.isFinite(ry)) return;

      if (pickMode === "box" || pickMode === "ocr") {
        const devX = Math.round(rx * screenW);
        const devY = Math.round(ry * screenH);
        if (!Number.isFinite(devX) || !Number.isFinite(devY)) return;
        const hitNodes = findNodesAtPoint(snapshot.nodes, devX, devY).slice(0, 12);
        const hit = hitNodes[0] ?? findNodeAtPoint(snapshot.nodes, devX, devY);
        if (!hit) {
          // 浮层已打开时点击空白区域直接关闭；未选中时才按比例坐标点兜底。
          if (selectedNode || ratioPoint) {
            onClearSelection();
          } else {
            onSelectPoint(null, [rx, ry], hitNodes);
          }
          return;
        }
        onSelectPoint(hit.index, [rx, ry], hitNodes);
      } else {
        onSelectPoint(null, [rx, ry], []);
      }
    },
    [
      snapshot,
      imageRect,
      pickMode,
      screenW,
      screenH,
      selectedNode,
      ratioPoint,
      onClearSelection,
      onSelectPoint,
    ],
  );

  const pickToolbar = (
    <View style={s.toolbarRow}>
      <View style={s.pickSegment}>
        {PICK_MODE_OPTIONS.map((item) => {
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

      <View style={s.toolbarActionsRight}>
        {snapshot ? (
          <Pressable
            onPress={() => setIsZoomed((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={isZoomed ? "还原适应屏幕" : "放大 1.8 倍"}
            style={({ pressed }) => [
              s.previewToggle,
              isZoomed && s.previewToggleActive,
              pressed && { opacity: 0.8 },
            ]}
          >
            <Feather
              name={isZoomed ? "zoom-out" : "zoom-in"}
              size={11}
              color={isZoomed ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
            />
            <AppText style={[s.previewToggleText, isZoomed && s.previewToggleTextActive]}>
              {isZoomed ? "1x" : "1.8x"}
            </AppText>
          </Pressable>
        ) : null}

        <Pressable
          onPress={handleToggleLiveSync}
          disabled={isSyncing}
          accessibilityRole="switch"
          accessibilityState={{ checked: effectiveLiveSync, disabled: isSyncing }}
          accessibilityLabel="同步手机执行并自动刷新"
          style={({ pressed }) => [
            s.liveSyncBtn,
            effectiveLiveSync && s.liveSyncBtnActive,
            isSyncing && s.liveSyncBtnSyncing,
            pressed && !isSyncing && { opacity: 0.8 },
          ]}
        >
          <View style={[s.liveSyncDot, effectiveLiveSync && s.liveSyncDotActive]} />
          <AppText style={[s.liveSyncText, effectiveLiveSync && s.liveSyncTextActive]}>
            {isSyncing ? "同步中" : "同步"}
          </AppText>
        </Pressable>

        <StudioButton
          label={loadingScreen ? "刷新" : snapshot ? "刷新" : "获取"}
          variant={snapshot ? "secondary" : "primary"}
          size="sm"
          icon="refresh-cw"
          loading={loadingScreen}
          onPress={() => void handleCaptureScreen()}
          style={s.toolbarCaptureBtn}
        />

        {onOpenSteps ? (
          <Pressable
            onPress={onOpenSteps}
            accessibilityRole="button"
            accessibilityLabel={`查看已录步骤，共 ${stepsCount} 步`}
            style={({ pressed }) => [s.stepsSwitchChip, pressed && { opacity: 0.8 }]}
          >
            <Feather name="list" size={11} color={STUDIO_COLORS.accent} />
            <AppText style={s.stepsSwitchChipText}>步骤({stepsCount})</AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  const surfaceElement =
    snapshot && surfaceSize ? (
      <Pressable
        onPress={handleSurfacePress}
        style={[s.canvasSurface, { width: surfaceSize.w, height: surfaceSize.h }]}
      >
        {snapshot.screenshot?.uri ? (
          <Image
            source={{ uri: snapshot.screenshot.uri }}
            style={{ width: surfaceSize.w, height: surfaceSize.h }}
            resizeMode="stretch"
          />
        ) : null}

        {/* Interactive Layout Boxes Overlay */}
        {imageRect ? (
          <LayoutBoxesOverlay boxes={layoutBoxRects} showLabels={!snapshot.screenshot?.uri} />
        ) : null}

        {/* Selected Layout Box Highlight + Crisp Badge */}
        {selectedBoxRect && selectedNode ? (
          <View pointerEvents="none" style={[s.layoutBox, s.layoutBoxSelected, selectedBoxRect]}>
            <View
              style={[
                s.selectedBoxBadge,
                selectedBoxRect.top >= 20 ? s.selectedBoxBadgeTop : s.selectedBoxBadgeInside,
              ]}
            >
              <AppText style={s.selectedBoxBadgeText} numberOfLines={1}>
                {formatNodeLabel(selectedNode)}
              </AppText>
            </View>
          </View>
        ) : null}

        {/* Ratio Tap Marker */}
        {ratioPoint && imageRect && (pickMode === "ratio" || !selectedNode) ? (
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
    ) : null;

  return (
    <>
      {/* 独立超紧凑 34px 工具条，位于画布上方，绝不遮挡手机状态栏或顶部搜索栏 */}
      <View style={s.canvasTopBar}>{pickToolbar}</View>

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
            onPress={onCrossReturn}
            style={({ pressed }) => [s.crossQuickBtn, pressed && { opacity: 0.85 }]}
          >
            <AppText style={s.crossQuickBtnText}>横滑切回</AppText>
          </Pressable>
        </View>
      ) : null}

      {/* Device Screen Canvas — flex:1 + onLayout 自适应剩余视口，默认 1x 零滚动无黑边 */}
      <View style={s.canvasShell} onLayout={handleShellLayout}>
        {snapshot ? (
          <>
            {isZoomed ? (
              <ScrollView
                style={s.zoomScroll}
                contentContainerStyle={s.zoomContent}
                showsVerticalScrollIndicator
                bounces={false}
                onScrollBeginDrag={handleScrollBeginDrag}
                onScrollEndDrag={handleScrollEndDrag}
                onMomentumScrollEnd={handleScrollEndDrag}
              >
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator
                  bounces={false}
                  nestedScrollEnabled
                  contentContainerStyle={s.zoomContent}
                  onScrollBeginDrag={handleScrollBeginDrag}
                  onScrollEndDrag={handleScrollEndDrag}
                  onMomentumScrollEnd={handleScrollEndDrag}
                >
                  <View style={s.zoomStage}>
                    <Pressable
                      onPress={onClearSelection}
                      accessibilityLabel="关闭操作浮层"
                      style={StyleSheet.absoluteFill}
                    />
                    {surfaceElement}
                  </View>
                </ScrollView>
              </ScrollView>
            ) : (
              <View style={s.canvasStage}>
                <Pressable
                  onPress={onClearSelection}
                  accessibilityLabel="关闭操作浮层"
                  style={StyleSheet.absoluteFill}
                />
                {surfaceElement}
              </View>
            )}

            {/* 只有真的跳出了主 App 才显示底部手势条，平时不挡手机截图底部的导航栏 */}
            {isCrossApp ? (
              <Pressable
                onPress={onCrossReturn}
                style={({ pressed }) => [s.gestureBar, pressed && s.gestureBarPressed]}
              >
                <View style={s.gestureBarPill} />
                <AppText style={s.gestureBarText}>
                  底部手势条{gestureDir === "left" ? "向左" : "向右"}横滑 → 切回原 App
                </AppText>
              </Pressable>
            ) : null}
          </>
        ) : (
          <View style={s.emptyCanvas}>
            <View style={s.emptyIconWrap}>
              <Feather name="smartphone" size={26} color={STUDIO_COLORS.accent} />
            </View>
            <AppText style={s.emptyTitle}>
              {session ? "尚未获取手机画面" : "先连接你的手机"}
            </AppText>
            <AppText style={s.emptyDesc}>
              {screenError
                ? screenError
                : session
                  ? canCapture
                    ? "获取画面后点选控件，就能自动生成白话步骤。"
                    : "未发现 ui_dump 或脚本工具，请在「连接手机」确认 AutoJs6 Bridge 版本。"
                  : "连接 AutoJs6 后可点选控件，自动生成步骤，不用写代码。"}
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
    </>
  );
});
