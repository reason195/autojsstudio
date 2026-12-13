import { Feather } from "@expo/vector-icons";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { AiAgentSection } from "@/components/studio/AiAgentSection";
import AiServiceSettings from "@/components/studio/AiServiceSettings";
import { BlockEditorSection } from "@/components/studio/BlockEditorSection";
import { DeviceWorkspace } from "@/components/studio/DeviceWorkspace";
import { DiagnosePanel } from "@/components/studio/DiagnosePanel";
import { ProjectLibraryModal } from "@/components/studio/ProjectLibraryModal";
import { ScriptExportModal } from "@/components/studio/ScriptExportModal";
import { TapRecordWorkspace } from "@/components/studio/TapRecordWorkspace";
import { AppText } from "@/components/ui/app-text";
import { KeyboardAwareScrollView, useKeyboardHeight } from "@/components/ui/keyboard-aware";
import { SheetModal } from "@/components/ui/sheet-modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { ToastBanner } from "@/components/ui/toast-banner";
import { LAYOUT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { useProjectLibrary } from "@/hooks/use-project-library";
import { generateCodeWithMap, offsetBlockLineRanges } from "@/lib/autojs/codegen";
import { diagnoseScript } from "@/lib/autojs/diagnose";
import {
  emptyPlugins,
  type Block,
  type BlockType,
  type DevicePlugins,
  type DeviceRunResult,
} from "@/lib/autojs/models";
import { seedTestAiProviders } from "@/lib/dev/seed-test-ai";
import { buildScriptRunArguments, findRunnableScriptTool } from "@/lib/mcp/client";
import {
  parseDevicePluginStatuses,
  parseDeviceSummary,
  type DeviceSummary,
} from "@/lib/mcp/device-info";
import type { McpSession } from "@/lib/mcp/session";
import { isRecord } from "@/lib/shared/guards";
import { summarizeTrafficWindow } from "@/lib/mcp/proxypin";
import { formatJson } from "@/lib/shared/json";
import { generateUniqueBlockId } from "@/lib/studio/block-editor";
import { getScriptFilename } from "@/lib/studio/export-script";
import {
  DEFAULT_STUDIO_GUARDS,
  wrapScriptWithGuardsWithOffset,
  type StudioGuards,
} from "@/lib/studio/tap-builder";

type Panel = "record" | "agent" | "device";
type FeatherName = ComponentProps<typeof Feather>["name"];

const NAV_ITEMS: { key: Panel; icon: FeatherName; label: string }[] = [
  { key: "record", icon: "mouse-pointer", label: "录脚本" },
  { key: "agent", icon: "cpu", label: "AI 助手" },
  { key: "device", icon: "smartphone", label: "连接手机" },
];

function formatRunOutput(value: unknown): string {
  if (typeof value === "string") return value;
  if (isRecord(value) && Array.isArray(value.content)) {
    const texts = value.content
      .map((item) => (isRecord(item) && typeof item.text === "string" ? item.text : null))
      .filter((item): item is string => Boolean(item));
    if (texts.length > 0) return texts.join("\n");
  }
  return formatJson(value);
}

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { width } = useWindowDimensions();
  const isHydrated = useIsHydrated();
  const isWide = (Platform.OS !== "web" || isHydrated) && width >= LAYOUT.wideBreakpoint;

  const {
    library,
    project,
    storageReady,
    corruptedError,
    hasBackup,
    notice,
    noticeTone,
    setNotice,
    clearNotice,
    canUndo,
    canRedo,
    undo,
    redo,
    updateActiveProject,
    selectProject,
    createProject,
    renameProject,
    duplicateProject,
    deleteProject,
    restoreBackup,
    resetCorrupted,
    rewriting,
    canUndoAi,
    lastAiDiff,
    rewriteWithAi,
    cancelAiRewrite,
    dismissAiDiff,
  } = useProjectLibrary();

  const [panel, setPanel] = useState<Panel>("record");
  const [advancedBlocksMode, setAdvancedBlocksMode] = useState(false);
  const isZeroScrollRecord = panel === "record" && !advancedBlocksMode;
  const [prompt, setPrompt] = useState("");
  const [guards, setGuards] = useState<StudioGuards>(DEFAULT_STUDIO_GUARDS);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);

  const [libraryVisible, setLibraryVisible] = useState(false);
  const [exportVisible, setExportVisible] = useState(false);
  const [diagVisible, setDiagVisible] = useState(false);
  const [aiSettingsVisible, setAiSettingsVisible] = useState(false);

  const [bridgeReady, setBridgeReady] = useState(false);
  const [mcpSession, setMcpSession] = useState<McpSession | null>(null);
  const [proxypinSession, setProxypinSession] = useState<McpSession | null>(null);
  const [plugins, setPlugins] = useState<DevicePlugins>(emptyPlugins);
  const [deviceSummary, setDeviceSummary] = useState<DeviceSummary>({});
  const [pluginsRefreshing, setPluginsRefreshing] = useState(false);
  const [pluginRefreshSignal, setPluginRefreshSignal] = useState(0);
  const [runningOnDevice, setRunningOnDevice] = useState(false);
  const [deviceRunResult, setDeviceRunResult] = useState<DeviceRunResult | null>(null);

  const lastEndpointRef = useRef<string | null>(null);
  const runningOnDeviceRef = useRef(false);
  // 会话代数：换设备后旧请求的返回值不允许再写进当前 UI。
  const sessionEpochRef = useRef(0);

  const scriptFilename = useMemo(() => getScriptFilename(project), [project]);
  const { code: rawCode, blockRanges: rawBlockRanges } = useMemo(
    () => generateCodeWithMap(project),
    [project],
  );
  const { code, lineOffset: guardLineOffset } = useMemo(
    () => wrapScriptWithGuardsWithOffset(rawCode, guards),
    [rawCode, guards],
  );
  const displayBlockRanges = useMemo(
    () => offsetBlockLineRanges(rawBlockRanges, guardLineOffset),
    [rawBlockRanges, guardLineOffset],
  );

  const diagnostics = useMemo(() => diagnoseScript(rawCode, plugins), [rawCode, plugins]);
  const diagnosticErrorCount = useMemo(
    () => diagnostics.filter((item) => item.severity === "ERROR").length,
    [diagnostics],
  );
  const diagnosticWarnCount = diagnostics.length - diagnosticErrorCount;

  const runnableScriptTool = useMemo(
    () => (mcpSession ? findRunnableScriptTool(mcpSession.tools) : null),
    [mcpSession],
  );
  const canRunOnDevice = Boolean(mcpSession && runnableScriptTool);

  useEffect(() => {
    void seedTestAiProviders().catch(() => {
      // Best-effort dev seeding; manual AI settings remain available.
    });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      clearNotice();
    }, 4500);
    return () => clearTimeout(timer);
  }, [notice, clearNotice]);

  const handleSessionChanged = useCallback((nextSession: McpSession | null) => {
    const nextEndpoint = nextSession?.endpoint ?? null;
    if (!nextSession || nextEndpoint !== lastEndpointRef.current) {
      sessionEpochRef.current += 1;
      setPlugins(emptyPlugins);
      setDeviceSummary({});
      setDeviceRunResult(null);
    }
    lastEndpointRef.current = nextEndpoint;
    setMcpSession(nextSession);
  }, []);

  const handleDeviceInfoUpdated = useCallback((result: unknown) => {
    const parsedPlugins = parseDevicePluginStatuses(result);
    if (Object.keys(parsedPlugins).length > 0) {
      setPlugins((prev) => ({ ...prev, ...parsedPlugins }));
    }
    const parsedSummary = parseDeviceSummary(result);
    if (Object.keys(parsedSummary).length > 0) {
      setDeviceSummary((prev) => ({ ...prev, ...parsedSummary }));
    }
  }, []);

  const handleRewrite = useCallback(async () => {
    const outcome = await rewriteWithAi(prompt);
    if (outcome.needsAiSettings) {
      setAiSettingsVisible(true);
    }
  }, [prompt, rewriteWithAi]);

  const handleJumpToBlock = useCallback((blockId: string) => {
    setFocusedBlockId(blockId);
    setDiagVisible(false);
    setPanel("record");
    setAdvancedBlocksMode(true);
  }, []);

  const handlePromptHandoff = useCallback(
    (nextPrompt: string) => {
      setPrompt(nextPrompt);
      setDiagVisible(false);
      setPanel("record");
      setAdvancedBlocksMode(false);
      setNotice("已填入指令，展开「AI 帮我改」即可应用。", "info");
    },
    [setNotice],
  );

  const handleRefreshPlugins = useCallback(() => {
    setPluginRefreshSignal((value) => value + 1);
  }, []);

  // 试跑后用 ProxyPin 通用抓包做验收：统计时间窗内新增流量与异常/风控响应。
  const observeTaskTraffic = useCallback(
    async (sinceIso: string) => {
      if (!proxypinSession) return null;
      try {
        return await summarizeTrafficWindow(proxypinSession, sinceIso, undefined, {
          limit: 100,
          maxDetailChecks: 8,
        });
      } catch {
        // 抓包验收失败不影响试跑结果本身。
        return null;
      }
    },
    [proxypinSession],
  );

  const handleRunOnDevice = useCallback(async () => {
    if (!mcpSession || !runnableScriptTool || runningOnDeviceRef.current) {
      if (!mcpSession) {
        setPanel("device");
        setNotice("请先连接手机后再试跑脚本。", "info");
      }
      return;
    }
    runningOnDeviceRef.current = true;
    setRunningOnDevice(true);
    const startedAt = Date.now();
    const epoch = sessionEpochRef.current;
    try {
      const args = buildScriptRunArguments(runnableScriptTool, code, scriptFilename);
      const result = await mcpSession.client.callTool(
        runnableScriptTool,
        args,
        mcpSession.mode,
        mcpSession.protocolVersion,
      );
      // 期间换了设备/断开连接：结果属于上一台手机，丢弃。
      if (sessionEpochRef.current !== epoch) return;
      const elapsedMs = Date.now() - startedAt;
      const isErr = isRecord(result) && result.isError === true;
      const text = formatRunOutput(result);
      setDeviceRunResult({ ok: !isErr, text, elapsedMs });
      const trafficSummary = isErr
        ? null
        : await observeTaskTraffic(new Date(startedAt).toISOString());
      const base = isErr
        ? `试跑失败（${elapsedMs} ms）`
        : `已在设备试跑 ${scriptFilename}（${elapsedMs} ms）`;
      let verify = "";
      let tone: "success" | "warn" | "error" = isErr ? "error" : "success";
      if (!isErr && trafficSummary) {
        if (trafficSummary.errors.length > 0) {
          const firstErr = trafficSummary.errors[0];
          verify = `；抓包 ${trafficSummary.totalFlows} 条（异常/风控 ${trafficSummary.errors.length} 条：${firstErr.message}）`;
          tone = "warn";
        } else if (trafficSummary.businessFlows > 0) {
          verify = `；抓包新增 ${trafficSummary.totalFlows} 条（业务接口 ${trafficSummary.businessFlows} 条）`;
        } else if (trafficSummary.totalFlows > 0) {
          verify = `；抓包新增 ${trafficSummary.totalFlows} 条`;
        } else {
          verify = "；抓包时间窗内暂无新流量";
        }
      }
      setNotice(base + verify, tone);
    } catch (error) {
      if (sessionEpochRef.current !== epoch) return;
      const elapsedMs = Date.now() - startedAt;
      const message = error instanceof Error ? error.message : "试跑失败";
      setDeviceRunResult({ ok: false, text: message, elapsedMs });
      setNotice(message, "error");
    } finally {
      runningOnDeviceRef.current = false;
      setRunningOnDevice(false);
    }
  }, [mcpSession, runnableScriptTool, code, scriptFilename, setNotice, observeTaskTraffic]);

  const handleInsertTapBlock = useCallback(
    (block: { type: BlockType; params: Block["params"] }) => {
      // 函数式更新：基于最新项目状态追加，避免快速连点/异步回调拿到过期 project 丢步骤。
      updateActiveProject((current) => {
        const id = generateUniqueBlockId(current, block.type);
        const nextBlock: Block = {
          id,
          type: block.type,
          ...(block.params ? { params: block.params } : {}),
        };
        return { ...current, root: [...current.root, nextBlock] };
      });
    },
    [updateActiveProject],
  );

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      {/* Streamlined Studio Header */}
      <View style={s.header}>
        <View style={s.headerLeft}>
          <Pressable
            onPress={() => setLibraryVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="切换或管理本地项目"
            style={({ pressed }) => [s.projectPill, pressed && s.projectPillPressed]}
          >
            <View
              style={[
                s.connDot,
                { backgroundColor: bridgeReady ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted },
              ]}
            />
            <AppText style={s.projectPillName} numberOfLines={1}>
              {project.name}
            </AppText>
            <AppText style={s.projectCountText}>
              {storageReady ? `(${library.projects.length})` : ""}
            </AppText>
            <Feather name="chevron-down" size={14} color={STUDIO_COLORS.textSecondary} />
          </Pressable>

          {panel === "record" && (canUndo || canRedo) ? (
            <View style={s.undoGroup}>
              <StudioButton
                variant="ghost"
                size="sm"
                icon="rotate-ccw"
                accessibilityLabel="撤销"
                disabled={!canUndo}
                onPress={undo}
                style={s.headerIconBtn}
              />
              <StudioButton
                variant="ghost"
                size="sm"
                icon="rotate-cw"
                accessibilityLabel="重做"
                disabled={!canRedo}
                onPress={redo}
                style={s.headerIconBtn}
              />
            </View>
          ) : null}
        </View>

        <View style={s.headerRight}>
          {diagnosticErrorCount > 0 || diagnosticWarnCount > 0 ? (
            <StatusBadge
              // 窄屏收紧：只留图标 + 数字，避免把项目名和撤销组挤掉。
              label={String(diagnosticErrorCount > 0 ? diagnosticErrorCount : diagnosticWarnCount)}
              icon="alert-triangle"
              tone={diagnosticErrorCount > 0 ? "error" : "warn"}
              accessibilityLabel={`${
                diagnosticErrorCount > 0
                  ? `${diagnosticErrorCount} 个诊断错误`
                  : `${diagnosticWarnCount} 条警告`
              }，点击查看`}
              onPress={() => setDiagVisible(true)}
            />
          ) : null}

          <StudioButton
            variant="ghost"
            size="sm"
            icon="code"
            accessibilityLabel="查看或导出脚本"
            onPress={() => setExportVisible(true)}
            style={s.headerIconBtn}
          />

          <StudioButton
            label={runningOnDevice ? "试跑中" : canRunOnDevice ? "试跑" : "连接"}
            variant={canRunOnDevice ? "primary" : "secondary"}
            size="sm"
            icon={canRunOnDevice ? "play" : "smartphone"}
            loading={runningOnDevice}
            onPress={() => void handleRunOnDevice()}
            style={s.headerRunBtn}
          />

          <StudioButton
            variant="ghost"
            size="sm"
            icon="settings"
            accessibilityLabel="AI 服务设置"
            onPress={() => setAiSettingsVisible(true)}
            style={s.headerIconBtn}
          />
        </View>
      </View>

      {notice ? (
        <View
          style={[s.toastWrap, { bottom: LAYOUT.dockHeight + insets.bottom + 4 }]}
          pointerEvents="box-none"
        >
          <ToastBanner
            message={notice}
            tone={noticeTone}
            onDismiss={clearNotice}
            style={s.toastShadow}
          />
        </View>
      ) : null}

      <View style={s.workspaceRow}>
        {isWide ? (
          <View style={s.rail}>
            {NAV_ITEMS.map((item) => {
              const active = panel === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setPanel(item.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [
                    s.railItem,
                    active && s.railItemActive,
                    pressed && !active && s.railItemPressed,
                  ]}
                >
                  {active ? <View style={s.railIndicator} /> : null}
                  <Feather
                    name={item.icon}
                    size={18}
                    color={active ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
                  />
                  <AppText style={[s.railLabel, active && s.navLabelActive]} numberOfLines={1}>
                    {item.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {isZeroScrollRecord ? (
          <View style={s.zeroScrollViewport}>
            <TapRecordWorkspace
              isWide={isWide}
              project={project}
              session={mcpSession}
              guards={guards}
              onChangeGuards={setGuards}
              onInsertBlock={handleInsertTapBlock}
              onChangeProject={updateActiveProject}
              prompt={prompt}
              onChangePrompt={setPrompt}
              rewriting={rewriting}
              onRewrite={() => void handleRewrite()}
              onCancelRewrite={cancelAiRewrite}
              canUndoAi={canUndoAi}
              onUndoAi={undo}
              lastAiDiff={lastAiDiff}
              onDismissAiDiff={dismissAiDiff}
              deviceRunResult={deviceRunResult}
              code={code}
              onOpenDevice={() => setPanel("device")}
              onOpenAdvancedBlocks={() => setAdvancedBlocksMode(true)}
              onNotice={setNotice}
            />
          </View>
        ) : null}

        <KeyboardAwareScrollView
          style={isZeroScrollRecord ? s.hidden : s.scroll}
          contentContainerStyle={[s.content, isWide && s.contentWide]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[s.inner, isWide && s.innerWide]}>
            {panel === "record" && advancedBlocksMode ? (
              <View style={s.advWrap}>
                <View style={s.advBackBar}>
                  <StudioButton
                    label="返回零代码点选模式"
                    variant="secondary"
                    size="sm"
                    icon="arrow-left"
                    onPress={() => setAdvancedBlocksMode(false)}
                  />
                </View>
                <BlockEditorSection
                  project={project}
                  code={code}
                  blockRanges={displayBlockRanges}
                  focusedBlockId={focusedBlockId}
                  onSelectBlock={setFocusedBlockId}
                  onChangeProject={updateActiveProject}
                  onOpenExport={() => setExportVisible(true)}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  onUndo={undo}
                  onRedo={redo}
                  canRunOnDevice={canRunOnDevice}
                  runningOnDevice={runningOnDevice}
                  onRunOnDevice={() => void handleRunOnDevice()}
                  deviceRunResult={deviceRunResult}
                  hasErrorDiagnostics={diagnosticErrorCount > 0}
                />
              </View>
            ) : null}

            <AiAgentSection
              visible={panel === "agent"}
              session={mcpSession}
              proxypinSession={proxypinSession}
              onOpenDevice={() => setPanel("device")}
              onOpenAiSettings={() => setAiSettingsVisible(true)}
            />

            <DeviceWorkspace
              visible={panel === "device"}
              bridgeReady={bridgeReady}
              session={mcpSession}
              proxypinSession={proxypinSession}
              plugins={plugins}
              deviceSummary={deviceSummary}
              refreshing={pluginsRefreshing}
              refreshSignal={pluginRefreshSignal}
              onRefreshPlugins={handleRefreshPlugins}
              onBridgeReady={setBridgeReady}
              onSessionChanged={handleSessionChanged}
              onProxypinSessionChanged={setProxypinSession}
              onDeviceInfoUpdated={handleDeviceInfoUpdated}
              onPluginsRefreshingChange={setPluginsRefreshing}
              onNotice={setNotice}
              onUseInAi={handlePromptHandoff}
              onInsertRequestBlock={(block) => {
                handleInsertTapBlock(block);
                setPanel("record");
              }}
            />
          </View>
        </KeyboardAwareScrollView>
      </View>

      {!isWide && keyboardHeight === 0 ? (
        <View style={[s.dock, { paddingBottom: insets.bottom }]}>
          {NAV_ITEMS.map((item) => {
            const active = panel === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setPanel(item.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={s.dockItem}
              >
                <View
                  style={[s.dockIndicator, active && { backgroundColor: STUDIO_COLORS.accent }]}
                />
                <Feather
                  name={item.icon}
                  size={16}
                  color={active ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
                />
                <AppText style={[s.dockLabel, active && s.navLabelActive]} numberOfLines={1}>
                  {item.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/* Diagnostics Bottom Sheet (No longer occupies a permanent top-level Tab) */}
      <SheetModal
        visible={diagVisible}
        title="脚本检查与诊断"
        subtitle="点击定位对应步骤，或一键交给 AI 修复"
        onClose={() => setDiagVisible(false)}
      >
        <DiagnosePanel
          diagnostics={diagnostics}
          code={rawCode}
          blockRanges={rawBlockRanges}
          project={project}
          bridgeReady={bridgeReady}
          pluginsRefreshing={pluginsRefreshing}
          onLocateBlock={handleJumpToBlock}
          onRefreshPlugins={handleRefreshPlugins}
          onFixWithAi={handlePromptHandoff}
          onOpenDevice={() => {
            setDiagVisible(false);
            setPanel("device");
          }}
        />
      </SheetModal>

      <Modal
        visible={aiSettingsVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setAiSettingsVisible(false)}
      >
        <SafeAreaView style={s.modalSafe} edges={["top", "bottom"]}>
          <AiServiceSettings
            onBack={() => setAiSettingsVisible(false)}
            onClose={() => setAiSettingsVisible(false)}
            onSaved={() => setNotice("本地 AI 服务已保存，后续改写将直连所选服务", "success")}
          />
        </SafeAreaView>
      </Modal>

      <ProjectLibraryModal
        visible={libraryVisible}
        library={library}
        corruptedError={corruptedError}
        hasBackup={hasBackup}
        onClose={() => setLibraryVisible(false)}
        onSelectProject={selectProject}
        onCreateProject={createProject}
        onRenameProject={renameProject}
        onDuplicateProject={duplicateProject}
        onDeleteProject={deleteProject}
        onRestoreBackup={() => void restoreBackup()}
        onResetCorrupted={resetCorrupted}
      />

      <ScriptExportModal
        visible={exportVisible}
        project={project}
        code={code}
        onClose={() => setExportVisible(false)}
        onExportNotice={(message) => setNotice(message, "success")}
        onRunOnDevice={() => void handleRunOnDevice()}
        canRunOnDevice={canRunOnDevice}
        runningOnDevice={runningOnDevice}
        session={mcpSession}
        diagnosticErrorCount={diagnosticErrorCount}
        diagnosticWarnCount={diagnosticWarnCount}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: STUDIO_COLORS.bg,
  },
  modalSafe: {
    flex: 1,
    backgroundColor: STUDIO_COLORS.bg,
  },
  header: {
    height: LAYOUT.headerHeight,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.xs + 2,
    paddingHorizontal: SPACE.sm + 2,
    backgroundColor: STUDIO_COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: STUDIO_COLORS.border,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
    // 兜底：内容再宽也不许压到右侧「提醒/试跑」那组上面。
    overflow: "hidden",
  },
  projectPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    maxWidth: 210,
    // 窄屏时先压缩胶囊，别把撤销/重做挤到「提醒」徽标下面去。
    flexShrink: 1,
    minWidth: 0,
  },
  projectPillPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  connDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    flexShrink: 0,
  },
  projectPillName: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
    flexShrink: 1,
  },
  projectCountText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  undoGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    flexShrink: 0,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  headerIconBtn: {
    minHeight: 30,
    height: 30,
    width: 30,
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  headerRunBtn: {
    minHeight: 30,
    height: 30,
    paddingHorizontal: 10,
    paddingVertical: 0,
  },
  // 悬浮 toast：绝对定位盖在内容上方，不再把页面往下顶、吃掉可视面积
  toastWrap: {
    position: "absolute",
    left: SPACE.md,
    right: SPACE.md,
    zIndex: 60,
    elevation: 12,
  },
  toastShadow: {
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  workspaceRow: {
    flex: 1,
    flexDirection: "row",
    minHeight: 0,
  },
  rail: {
    width: LAYOUT.railWidth,
    backgroundColor: STUDIO_COLORS.surface,
    borderRightWidth: 1,
    borderRightColor: STUDIO_COLORS.border,
    paddingVertical: SPACE.md,
    alignItems: "center",
    gap: SPACE.sm,
  },
  railItem: {
    width: 54,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    position: "relative",
  },
  railItemActive: {
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  railItemPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  railIndicator: {
    position: "absolute",
    left: 0,
    top: 10,
    bottom: 10,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
    backgroundColor: STUDIO_COLORS.accent,
  },
  railLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: STUDIO_COLORS.textSecondary,
  },
  navLabelActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  zeroScrollViewport: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  hidden: {
    display: "none",
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: SPACE.md,
    paddingBottom: SPACE.xxl,
  },
  contentWide: {
    padding: SPACE.lg,
    alignItems: "center",
  },
  inner: {
    width: "100%",
    gap: SPACE.md,
  },
  innerWide: {
    maxWidth: LAYOUT.maxContentWidth,
  },
  advWrap: {
    gap: SPACE.sm,
  },
  advBackBar: {
    flexDirection: "row",
    alignItems: "center",
  },
  dock: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
    paddingHorizontal: SPACE.sm,
  },
  dockItem: {
    flex: 1,
    height: LAYOUT.dockHeight - 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    position: "relative",
  },
  dockIndicator: {
    position: "absolute",
    top: 0,
    width: 24,
    height: 2,
    borderRadius: 2,
    backgroundColor: "transparent",
  },
  dockLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: STUDIO_COLORS.textSecondary,
  },
});
