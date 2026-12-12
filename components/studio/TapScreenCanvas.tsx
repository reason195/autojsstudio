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
  onSelectPoint: (nodeIndex: number | null, ratio: [number, number]) => void;
  onClearSelection: () => void;
  hostPackage: string;
  onHostPackageDetected: (pkg: string) => void;
  gestureDir: GestureDirection;
  onCrossReturn: () => void;
  canvasHeight: number;
  dockAtTop?: boolean;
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

const PICK_MODE_OPTIONS: { key: TapPickMode; label: string }[] = [
  { key: "box", label: "框选" },
  { key: "ocr", label: "OCR 找字" },
  { key: "ratio", label: "坐标点" },
];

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
  canvasHeight,
  onOpenDevice,
  onNotice,
}: TapScreenCanvasProps) {
  const [previewFill, setPreviewFill] = useState(true);
  const [pickMode, setPickMode] = useState<TapPickMode>("box");
  const [loadingScreen, setLoadingScreen] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const abortRef = useRef<AbortController | null>(null);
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
    setCanvasSize({ w: 0, h: 0 });
    onSnapshotChange(null);
    onClearSelection();
  }, [sessionEndpoint, onSnapshotChange, onClearSelection]);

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
      onSnapshotChange(next);
      onClearSelection();
      const pkg = next.window?.packageName?.trim();
      if (pkg && !hostPackage.trim()) {
        onHostPackageDetected(pkg);
      }
      onNotice?.(`已刷新画面（${next.nodes.length} 个控件）`, "success");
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
  }, [
    session,
    hostPackage,
    onOpenDevice,
    onSnapshotChange,
    onClearSelection,
    onHostPackageDetected,
    onNotice,
  ]);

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

    if (pickMode === "box" || pickMode === "ocr") {
      const devX = Math.round(rx * (snapshot.screen.width || 1080));
      const devY = Math.round(ry * (snapshot.screen.height || 2400));
      const hit = findNodeAtPoint(snapshot.nodes, devX, devY);
      onSelectPoint(hit ? hit.index : null, [rx, ry]);
    } else {
      onSelectPoint(null, [rx, ry]);
    }
  };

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
        label={loadingScreen ? "读取中" : snapshot ? "刷新" : "获取画面"}
        variant={snapshot ? "secondary" : "primary"}
        size="sm"
        icon="refresh-cw"
        loading={loadingScreen}
        onPress={() => void handleCaptureScreen()}
      />
    </View>
  );

  return (
    <>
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
            onPress={onCrossReturn}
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
              {session ? "点右上角「获取画面」开始点选" : "先连接你的手机"}
            </AppText>
            <AppText style={s.emptyDesc}>
              {screenError
                ? screenError
                : session
                  ? canCapture
                    ? "读取到手机布局框后，点一下你想操作的按钮，就能自动生成白话步骤。"
                    : "未发现 ui_dump 或脚本工具，请在「连接手机」确认 AutoJs6 Bridge 版本。"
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
    </>
  );
});
