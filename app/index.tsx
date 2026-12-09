import { Feather } from "@expo/vector-icons";
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { AiAgentSection } from "@/components/studio/AiAgentSection";
import AiServiceSettings from "@/components/studio/AiServiceSettings";
import {
  BlockEditorSection,
  type DeviceRunResult,
} from "@/components/studio/BlockEditorSection";
import { DeviceOverviewSection } from "@/components/studio/DeviceOverviewSection";
import { DiagnosePanel } from "@/components/studio/DiagnosePanel";
import { McpBridgePanel } from "@/components/studio/McpBridgePanel";
import { ProjectLibraryModal } from "@/components/studio/ProjectLibraryModal";
import { ProxyPinPanel } from "@/components/studio/ProxyPinPanel";
import { ScriptExportModal } from "@/components/studio/ScriptExportModal";
import { UiInspectorPanel } from "@/components/studio/UiInspectorPanel";
import { WritePanel } from "@/components/studio/WritePanel";
import { AppText } from "@/components/ui/app-text";
import {
  KeyboardAwareScrollView,
  useKeyboardHeight,
} from "@/components/ui/keyboard-aware";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { ToastBanner } from "@/components/ui/toast-banner";
import { LAYOUT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { useProjectLibrary } from "@/hooks/use-project-library";
import { generateCodeWithMap } from "@/lib/autojs/codegen";
import { diagnoseScript } from "@/lib/autojs/diagnose";
import { emptyPlugins, type Block, type BlockType, type DevicePlugins } from "@/lib/autojs/models";
import { seedTestAiProviders } from "@/lib/dev/seed-test-ai";
import {
  buildScriptRunArguments,
  findRunnableScriptTool,
} from "@/lib/mcp/client";
import {
  parseDevicePluginStatuses,
  parseDeviceSummary,
  type DeviceSummary,
} from "@/lib/mcp/device-info";
import { isProxypinSession } from "@/lib/mcp/proxypin";
import type { McpSession } from "@/lib/mcp/session";
import { isRecord } from "@/lib/shared/guards";
import { generateUniqueBlockId } from "@/lib/studio/block-editor";
import { getScriptFilename } from "@/lib/studio/export-script";

type Panel = "write" | "blocks" | "diagnose" | "agent" | "device";
type FeatherName = ComponentProps<typeof Feather>["name"];

const NAV_ITEMS: { key: Panel; icon: FeatherName; label: string }[] = [
  { key: "write", icon: "terminal", label: "生成" },
  { key: "blocks", icon: "layers", label: "积木" },
  { key: "diagnose", icon: "shield", label: "诊断" },
  { key: "agent", icon: "cpu", label: "助手" },
  { key: "device", icon: "smartphone", label: "设备" },
];

const DEFAULT_PROMPT = "进入频道签到，识别倒计时并浏览 15 秒，然后关闭弹窗";

function formatRunOutput(value: unknown): string {
  if (typeof value === "string") return value;
  if (isRecord(value) && Array.isArray(value.content)) {
    const texts = value.content
      .map((item) => (isRecord(item) && typeof item.text === "string" ? item.text : null))
      .filter((item): item is string => Boolean(item));
    if (texts.length > 0) return texts.join("\n");
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { width } = useWindowDimensions();
  const isWide = width >= LAYOUT.wideBreakpoint;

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
    aiUndo,
    lastAiDiff,
    rewriteWithAi,
    undoLastAiRewrite,
    dismissAiDiff,
  } = useProjectLibrary();

  const [panel, setPanel] = useState<Panel>("write");
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [libraryVisible, setLibraryVisible] = useState(false);
  const [exportVisible, setExportVisible] = useState(false);
  const [aiSettingsVisible, setAiSettingsVisible] = useState(false);

  const [bridgeReady, setBridgeReady] = useState(false);
  const [mcpSession, setMcpSession] = useState<McpSession | null>(null);
  const [plugins, setPlugins] = useState<DevicePlugins>(emptyPlugins);
  const [deviceSummary, setDeviceSummary] = useState<DeviceSummary>({});
  const [pluginsRefreshing, setPluginsRefreshing] = useState(false);
  const [pluginRefreshSignal, setPluginRefreshSignal] = useState(0);
  const [runningOnDevice, setRunningOnDevice] = useState(false);
  const [deviceRunResult, setDeviceRunResult] = useState<DeviceRunResult | null>(null);

  const lastEndpointRef = useRef<string | null>(null);
  const runningOnDeviceRef = useRef(false);

  const scriptFilename = useMemo(() => getScriptFilename(project), [project]);
  const { code, blockRanges } = useMemo(
    () => generateCodeWithMap(project),
    [project],
  );

  const needsDiagnostics =
    panel === "write" ||
    panel === "blocks" ||
    panel === "diagnose" ||
    exportVisible;

  const diagnostics = useMemo(
    () => (needsDiagnostics ? diagnoseScript(code, plugins) : []),
    [needsDiagnostics, code, plugins],
  );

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
    setPanel("blocks");
  }, []);

  const handlePromptHandoff = useCallback(
    (nextPrompt: string) => {
      setPrompt(nextPrompt);
      setPanel("write");
      setNotice("已填入指令到生成页，可调整后点击「AI 改写」。", "info");
    },
    [setNotice],
  );

  const handleRefreshPlugins = useCallback(() => {
    setPluginRefreshSignal((value) => value + 1);
  }, []);

  const handleRunOnDevice = useCallback(async () => {
    if (!mcpSession || !runnableScriptTool || runningOnDeviceRef.current) return;
    runningOnDeviceRef.current = true;
    setRunningOnDevice(true);
    const startedAt = Date.now();
    try {
      const args = buildScriptRunArguments(
        runnableScriptTool,
        code,
        scriptFilename,
      );
      const result = await mcpSession.client.callTool(
        runnableScriptTool,
        args,
        mcpSession.mode,
        mcpSession.protocolVersion,
      );
      const elapsedMs = Date.now() - startedAt;
      const isErr = isRecord(result) && result.isError === true;
      const text = formatRunOutput(result);
      setDeviceRunResult({ ok: !isErr, text, elapsedMs });
      setNotice(
        isErr
          ? `设备执行返回错误（${elapsedMs} ms）`
          : `已在设备执行 ${scriptFilename}（${elapsedMs} ms）`,
        isErr ? "error" : "success",
      );
    } catch (error) {
      const elapsedMs = Date.now() - startedAt;
      const message =
        error instanceof Error ? error.message : "设备脚本执行失败。";
      setDeviceRunResult({ ok: false, text: message, elapsedMs });
      setNotice(message, "error");
    } finally {
      runningOnDeviceRef.current = false;
      setRunningOnDevice(false);
    }
  }, [mcpSession, runnableScriptTool, code, scriptFilename, setNotice]);

  const handleInsertInspectorBlock = useCallback(
    (block: { type: BlockType; params: Block["params"] }) => {
      const id = generateUniqueBlockId(project, block.type);
      const nextBlock: Block = { id, type: block.type, ...(block.params ? { params: block.params } : {}) };
      updateActiveProject({ ...project, root: [...project.root, nextBlock] });
    },
    [project, updateActiveProject],
  );

  const handleInsertInspectorCode = useCallback(
    (snippet: string) => handleInsertInspectorBlock({ type: "rawJs", params: { code: snippet } }),
    [handleInsertInspectorBlock],
  );

  const isProxypinOnline = Boolean(
    mcpSession && isProxypinSession(mcpSession.endpoint, mcpSession.tools),
  );

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.header}>
        <View style={s.headerLeft}>
          <View style={s.brandMark}>
            <Feather name="terminal" size={16} color={STUDIO_COLORS.onAccent} />
          </View>
          <Pressable
            onPress={() => setLibraryVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="切换或管理本地项目"
            style={({ pressed }) => [s.projectPill, pressed && s.projectPillPressed]}
          >
            <AppText style={s.projectPillName} numberOfLines={1}>
              {project.name}
            </AppText>
            <View style={s.projectCount}>
              <AppText style={s.projectCountText}>
                {storageReady ? library.projects.length : "…"}
              </AppText>
            </View>
            <Feather name="chevron-down" size={14} color={STUDIO_COLORS.accent} />
          </Pressable>
        </View>

        <View style={s.headerRight}>
          <StatusBadge
            label={bridgeReady ? "Bridge 在线" : "未连接"}
            tone={bridgeReady ? "online" : "offline"}
            dot
            onPress={() => setPanel("device")}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="settings"
            accessibilityLabel="AI 服务设置"
            onPress={() => setAiSettingsVisible(true)}
          />
        </View>
      </View>

      {notice ? (
        <View style={s.toastWrap}>
          <ToastBanner
            message={notice}
            tone={noticeTone}
            onDismiss={clearNotice}
          />
        </View>
      ) : null}

      <View style={s.workspaceRow}>
        {isWide ? (
          <View style={s.rail}>
            {NAV_ITEMS.map((item) => {
              const active = panel === item.key;
              const showDiagBadge =
                item.key === "diagnose" &&
                (diagnosticErrorCount > 0 || diagnosticWarnCount > 0);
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
                  <View style={s.iconWrap}>
                    <Feather
                      name={item.icon}
                      size={18}
                      color={
                        active ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary
                      }
                    />
                    {showDiagBadge ? (
                      <View
                        style={[
                          s.badgeDot,
                          {
                            backgroundColor:
                              diagnosticErrorCount > 0
                                ? STUDIO_COLORS.danger
                                : STUDIO_COLORS.warn,
                          },
                        ]}
                      />
                    ) : null}
                  </View>
                  <AppText
                    style={[s.railLabel, active && s.navLabelActive]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <KeyboardAwareScrollView
          style={s.scroll}
          contentContainerStyle={[
            s.content,
            isWide && s.contentWide,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[s.inner, isWide && s.innerWide]}>
            {panel === "write" ? (
              <WritePanel
                project={project}
                code={code}
                scriptFilename={scriptFilename}
                blockRanges={blockRanges}
                prompt={prompt}
                onChangePrompt={setPrompt}
                rewriting={rewriting}
                onRewrite={() => void handleRewrite()}
                canUndoAi={Boolean(aiUndo && aiUndo.projectId === project.id)}
                onUndoAi={undoLastAiRewrite}
                lastAiDiff={lastAiDiff}
                onDismissAiDiff={dismissAiDiff}
                corruptedError={corruptedError}
                onOpenLibrary={() => setLibraryVisible(true)}
                onOpenBlocks={() => setPanel("blocks")}
                onJumpToBlock={handleJumpToBlock}
                onOpenExport={() => setExportVisible(true)}
                onOpenDevice={() => setPanel("device")}
                canRunOnDevice={canRunOnDevice}
                runningOnDevice={runningOnDevice}
                onRunOnDevice={() => void handleRunOnDevice()}
                deviceRunResult={deviceRunResult}
                diagnosticErrorCount={diagnosticErrorCount}
                diagnosticWarnCount={diagnosticWarnCount}
                onOpenDiagnose={() => setPanel("diagnose")}
                onNotice={setNotice}
              />
            ) : null}

            {panel === "blocks" ? (
              <BlockEditorSection
                project={project}
                code={code}
                blockRanges={blockRanges}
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
            ) : null}

            {panel === "diagnose" ? (
              <DiagnosePanel
                diagnostics={diagnostics}
                code={code}
                blockRanges={blockRanges}
                project={project}
                bridgeReady={bridgeReady}
                pluginsRefreshing={pluginsRefreshing}
                onLocateBlock={handleJumpToBlock}
                onRefreshPlugins={handleRefreshPlugins}
                onFixWithAi={handlePromptHandoff}
                onOpenDevice={() => setPanel("device")}
              />
            ) : null}

            <AiAgentSection
              visible={panel === "agent"}
              session={mcpSession}
              onOpenDevice={() => setPanel("device")}
              onOpenAiSettings={() => setAiSettingsVisible(true)}
            />

            {panel === "device" ? (
              <DeviceOverviewSection
                bridgeReady={bridgeReady}
                session={mcpSession}
                plugins={plugins}
                deviceSummary={deviceSummary}
                refreshing={pluginsRefreshing}
                onRefreshPlugins={handleRefreshPlugins}
              />
            ) : null}

            <McpBridgePanel
              visible={panel === "device"}
              refreshSignal={pluginRefreshSignal}
              onBridgeReady={setBridgeReady}
              onSessionChanged={handleSessionChanged}
              onDeviceInfoUpdated={handleDeviceInfoUpdated}
              onPluginsRefreshingChange={setPluginsRefreshing}
              onNotice={setNotice}
            />

            <UiInspectorPanel
              key={mcpSession?.endpoint ?? "no-session"}
              visible={panel === "device"}
              session={mcpSession}
              onInsertBlock={handleInsertInspectorBlock}
              onInsertCode={handleInsertInspectorCode}
              onNotice={setNotice}
            />

            {panel === "device" && isProxypinOnline && mcpSession ? (
              <ProxyPinPanel
                session={mcpSession}
                onNotice={setNotice}
                onUseInAi={handlePromptHandoff}
              />
            ) : null}
          </View>
        </KeyboardAwareScrollView>
      </View>

      {!isWide && keyboardHeight === 0 ? (
        <View
          style={[
            s.dock,
            { paddingBottom: Math.max(8, insets.bottom + 6) },
          ]}
        >
          {NAV_ITEMS.map((item) => {
            const active = panel === item.key;
            const showDiagBadge =
              item.key === "diagnose" &&
              (diagnosticErrorCount > 0 || diagnosticWarnCount > 0);
            return (
              <Pressable
                key={item.key}
                onPress={() => setPanel(item.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={s.dockItem}
              >
                <View
                  style={[
                    s.dockIndicator,
                    active && { backgroundColor: STUDIO_COLORS.accent },
                  ]}
                />
                <View style={s.iconWrap}>
                  <Feather
                    name={item.icon}
                    size={18}
                    color={
                      active ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary
                    }
                  />
                  {showDiagBadge ? (
                    <View
                      style={[
                        s.badgeDot,
                        {
                          backgroundColor:
                            diagnosticErrorCount > 0
                              ? STUDIO_COLORS.danger
                              : STUDIO_COLORS.warn,
                        },
                      ]}
                    />
                  ) : null}
                </View>
                <AppText
                  style={[s.dockLabel, active && s.navLabelActive]}
                  numberOfLines={1}
                >
                  {item.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <Modal
        visible={aiSettingsVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setAiSettingsVisible(false)}
      >
        <SafeAreaView
          style={s.modalSafe}
          edges={["top", "bottom"]}
        >
          <AiServiceSettings
            onBack={() => setAiSettingsVisible(false)}
            onClose={() => setAiSettingsVisible(false)}
            onSaved={() =>
              setNotice(
                "本机 AI 服务已保存；后续改写将直连所选服务。",
                "success",
              )
            }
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingVertical: 10,
    backgroundColor: STUDIO_COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: STUDIO_COLORS.border,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flex: 1,
    minWidth: 0,
  },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  projectPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    maxWidth: 260,
    flexShrink: 1,
  },
  projectPillPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  projectPillName: {
    ...TYPO.button,
    color: STUDIO_COLORS.text,
    flexShrink: 1,
  },
  projectCount: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.bg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  projectCountText: {
    ...TYPO.caption,
    fontWeight: "700",
    color: STUDIO_COLORS.textSecondary,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexShrink: 0,
  },
  toastWrap: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
  },
  workspaceRow: {
    flex: 1,
    flexDirection: "row",
  },
  rail: {
    width: LAYOUT.railWidth,
    backgroundColor: STUDIO_COLORS.surface,
    borderRightWidth: 1,
    borderRightColor: STUDIO_COLORS.border,
    paddingVertical: SPACE.md,
    gap: SPACE.xs,
    alignItems: "center",
  },
  railItem: {
    width: 56,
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
    left: -6,
    top: 10,
    bottom: 10,
    width: 3,
    borderRadius: 2,
    backgroundColor: STUDIO_COLORS.accent,
  },
  railLabel: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: SPACE.lg,
    paddingBottom: SPACE.xxl,
  },
  contentWide: {
    padding: SPACE.xl,
    paddingBottom: SPACE.xxl,
    alignItems: "center",
  },
  inner: {
    width: "100%",
    gap: SPACE.md,
  },
  innerWide: {
    maxWidth: LAYOUT.maxContentWidth,
  },
  iconWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeDot: {
    position: "absolute",
    top: -2,
    right: -4,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  dock: {
    flexDirection: "row",
    justifyContent: "space-around",
    backgroundColor: STUDIO_COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
    paddingTop: 2,
  },
  dockItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 6,
    gap: 3,
    minHeight: 48,
    position: "relative",
  },
  dockIndicator: {
    position: "absolute",
    top: 0,
    width: 24,
    height: 2,
    borderRadius: 1,
    backgroundColor: "transparent",
  },
  dockLabel: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  navLabelActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
});
