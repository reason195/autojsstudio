import { Feather } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { getTestProviders, type TestMcpProvider } from "@/lib/dev/test-providers";
import {
  loadBridgeHistory,
  rememberBridgeEndpoint,
  removeBridgeEndpoint,
} from "@/lib/mcp/bridge-history";
import {
  CURRENT_MCP_PROTOCOL,
  LEGACY_MCP_PROTOCOL,
  McpClient,
  McpClientError,
  extractSimpleSchemaFields,
  getScriptExecutionDetails,
  getTransportSecurityInfo,
  isScriptExecutionTool,
  type McpTool,
  type ProtocolMode,
} from "@/lib/mcp/client";
import { findDeviceInfoTool, findPluginTool } from "@/lib/mcp/device-info";
import { classifyToolFailure } from "@/lib/mcp/error-codes";
import type { McpSession } from "@/lib/mcp/session";
import {
  buildJsonFromForm,
  defaultArguments,
  extractFormDraft,
  parseJsonObjectSafe,
  type FormDraft,
} from "@/lib/mcp/tool-form";
import { isRecord } from "@/lib/shared/guards";
import { formatJson } from "@/lib/shared/json";
import { copyTextToClipboard } from "@/lib/studio/clipboard";
import { InlineAlert, ToolCallCard, ToolResponse, type StatusTone } from "./McpToolCallCard";

export type McpBridgePanelProps = {
  visible: boolean;
  refreshSignal?: number;
  onBridgeReady?: (ready: boolean) => void;
  onDeviceInfo?: (result: unknown) => void;
  onDeviceInfoUpdated?: (result: unknown) => void;
  onSessionChanged?: (session: McpSession | null) => void;
  onPluginsRefreshingChange?: (refreshing: boolean) => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
};

type DiscoveryOutcome = {
  client: McpClient;
  tools: McpTool[];
  mode: ProtocolMode;
  protocolVersion: string;
};

const testProviders = getTestProviders();
const defaultTestMcp =
  testProviders?.mcp.find((provider) => provider.default) ?? testProviders?.mcp[0];

function isRecordResultError(value: unknown): boolean {
  return isRecord(value) && value.isError === true;
}

export function McpBridgePanel({
  visible,
  refreshSignal,
  onBridgeReady,
  onDeviceInfo,
  onDeviceInfoUpdated,
  onSessionChanged,
  onPluginsRefreshingChange,
  onNotice,
}: McpBridgePanelProps) {
  const [endpoint, setEndpoint] = useState(defaultTestMcp?.endpoint ?? "");
  const [token, setToken] = useState(defaultTestMcp?.token ?? "");
  const [showToken, setShowToken] = useState(false);
  const [mode, setMode] = useState<ProtocolMode>(defaultTestMcp?.mode ?? "modern");
  const [protocolVersion, setProtocolVersion] = useState(
    defaultTestMcp?.protocolVersion ?? CURRENT_MCP_PROTOCOL,
  );
  const [history, setHistory] = useState<string[]>([]);
  const [activeClient, setActiveClient] = useState<McpClient | null>(null);
  const [activeMode, setActiveMode] = useState<ProtocolMode>("modern");
  const [activeVersion, setActiveVersion] = useState(CURRENT_MCP_PROTOCOL);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [selectedToolName, setSelectedToolName] = useState("");
  const [argsText, setArgsText] = useState("{}");
  const [formDraft, setFormDraft] = useState<FormDraft>({});
  const [argInputMode, setArgInputMode] = useState<"form" | "json">("form");
  const [busy, setBusy] = useState(false);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const [status, setStatus] = useState("");
  const [statusTone, setStatusTone] = useState<StatusTone>("muted");
  const [lastResult, setLastResult] = useState<unknown>(null);

  const autoStartedRef = useRef(false);
  const lastRefreshRef = useRef(refreshSignal ?? 0);
  const connectSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    void loadBridgeHistory().then((items) => {
      if (mountedRef.current) setHistory(items);
    });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const selectedTool = useMemo(
    () => tools.find((tool) => tool.name === selectedToolName) ?? null,
    [tools, selectedToolName],
  );

  const schemaAnalysis = useMemo(
    () =>
      selectedTool
        ? extractSimpleSchemaFields(selectedTool)
        : { fields: [], hasComplexFields: false },
    [selectedTool],
  );

  const toolOptions = useMemo(
    () =>
      tools.map((tool) => ({
        value: tool.name,
        label: tool.name,
        description: tool.description || "未提供描述",
        mono: true,
      })),
    [tools],
  );

  const presetOptions = useMemo(
    () =>
      (testProviders?.mcp ?? []).map((provider) => ({
        value: provider.id,
        label: provider.name,
        description: provider.endpoint,
      })),
    [],
  );

  const activePresetId = testProviders?.mcp.find((provider) => provider.endpoint === endpoint)?.id;

  const transportPreview = useMemo(() => {
    if (!endpoint.trim()) return null;
    try {
      return getTransportSecurityInfo(endpoint, token);
    } catch {
      return null;
    }
  }, [endpoint, token]);

  const emitDeviceInfo = (result: unknown) => {
    onDeviceInfo?.(result);
    onDeviceInfoUpdated?.(result);
  };

  const invalidateConnection = () => {
    connectSeqRef.current += 1;
    setActiveClient(null);
    setTools([]);
    setSelectedToolName("");
    setLastResult(null);
    onPluginsRefreshingChange?.(false);
    onBridgeReady?.(false);
    onSessionChanged?.(null);
  };

  const refreshDeviceInformation = async (
    client: McpClient,
    availableTools: McpTool[],
    currentMode: ProtocolMode,
    currentVersion: string,
    seq: number,
  ) => {
    const candidates = [findDeviceInfoTool(availableTools), findPluginTool(availableTools)].filter(
      Boolean,
    ) as McpTool[];
    if (!candidates.length) {
      if (mountedRef.current && connectSeqRef.current === seq) {
        setStatus("已连接；Bridge 未暴露 device_info 或插件清单工具，插件状态保持未知。");
        setStatusTone("warn");
      }
      return;
    }
    onPluginsRefreshingChange?.(true);
    try {
      for (const tool of candidates) {
        if (!mountedRef.current || connectSeqRef.current !== seq) return;
        try {
          const result = await client.callTool(tool, {}, currentMode, currentVersion);
          if (!mountedRef.current || connectSeqRef.current !== seq) return;
          emitDeviceInfo(result);
        } catch {
          // Best-effort read-only probe.
        }
      }
    } finally {
      if (mountedRef.current && connectSeqRef.current === seq) {
        onPluginsRefreshingChange?.(false);
      }
    }
  };

  const discover = async (
    targetEndpoint = endpoint,
    targetToken = token,
    preferredMode: ProtocolMode = mode,
    preferredVersion = protocolVersion,
  ): Promise<DiscoveryOutcome | null> => {
    if (!targetEndpoint.trim()) {
      setStatus("请填写 MCP Bridge 地址。");
      setStatusTone("warn");
      return null;
    }

    const seq = ++connectSeqRef.current;
    setBusy(true);
    setStatus("");

    try {
      const attempt = async (
        attemptMode: ProtocolMode,
        version: string,
      ): Promise<DiscoveryOutcome | null> => {
        const client = new McpClient({ endpoint: targetEndpoint, bearerToken: targetToken });
        try {
          const discovered = await client.listTools(attemptMode, version);
          return { client, tools: discovered, mode: attemptMode, protocolVersion: version };
        } catch (error) {
          if (error instanceof McpClientError && error.supportedVersions?.length) {
            const modern = error.supportedVersions.find((item) => item.startsWith("2026-"));
            if (modern && modern !== version) {
              const retry = new McpClient({ endpoint: targetEndpoint, bearerToken: targetToken });
              const discovered = await retry.listTools("modern", modern);
              return { client: retry, tools: discovered, mode: "modern", protocolVersion: modern };
            }
          }
          throw error;
        }
      };

      let outcome: DiscoveryOutcome | null = null;
      try {
        outcome = await attempt(preferredMode, preferredVersion);
      } catch (error) {
        const legacyPossible =
          error instanceof McpClientError && (error.legacyCompatible || preferredMode === "modern");
        if (!legacyPossible) throw error;
        outcome = await attempt("legacy", LEGACY_MCP_PROTOCOL);
      }

      if (!mountedRef.current || connectSeqRef.current !== seq || !outcome) {
        return null;
      }

      const resolvedVersion =
        outcome.mode === "legacy" ? LEGACY_MCP_PROTOCOL : outcome.protocolVersion;

      setActiveClient(outcome.client);
      setActiveMode(outcome.mode);
      setActiveVersion(resolvedVersion);
      setTools(outcome.tools);
      setSelectedToolName("");
      setLastResult(null);
      setMode(outcome.mode);
      setProtocolVersion(resolvedVersion);
      setStatus(`Bridge 已连接 · 发现 ${outcome.tools.length} 个工具`);
      setStatusTone("ok");

      onBridgeReady?.(true);
      onSessionChanged?.({
        client: outcome.client,
        tools: outcome.tools,
        mode: outcome.mode,
        protocolVersion: resolvedVersion,
        endpoint: outcome.client.endpoint,
      });

      void rememberBridgeEndpoint(outcome.client.endpoint).then((nextHistory) => {
        if (mountedRef.current) setHistory(nextHistory);
      });

      void refreshDeviceInformation(
        outcome.client,
        outcome.tools,
        outcome.mode,
        resolvedVersion,
        seq,
      );
      return outcome;
    } catch (error) {
      if (!mountedRef.current || connectSeqRef.current !== seq) return null;
      const message =
        error instanceof McpClientError
          ? error.message
          : error instanceof Error
            ? error.message
            : "MCP Bridge 请求失败。";
      const prefix =
        error instanceof McpClientError &&
        (error.errorCode === "PAIRING_REQUIRED" ||
          error.errorCode === "PAIRING_DENIED" ||
          error.errorCode === "AUTH_FAILED")
          ? ""
          : "连接失败：";
      setStatus(`${prefix}${message}`);
      setStatusTone(
        error instanceof McpClientError && error.errorCode === "PAIRING_REQUIRED"
          ? "warn"
          : "error",
      );
      onBridgeReady?.(false);
      onSessionChanged?.(null);
      return null;
    } finally {
      if (mountedRef.current && connectSeqRef.current === seq) {
        setBusy(false);
      }
    }
  };

  const applyTestProvider = (provider: TestMcpProvider) => {
    setEndpoint(provider.endpoint);
    setToken(provider.token ?? "");
    setMode(provider.mode ?? "modern");
    setProtocolVersion(provider.protocolVersion ?? CURRENT_MCP_PROTOCOL);
    invalidateConnection();
    setStatus(`已选择预设「${provider.name}」，正在连接…`);
    setStatusTone("muted");
    void discover(
      provider.endpoint,
      provider.token ?? "",
      provider.mode ?? "modern",
      provider.protocolVersion ?? CURRENT_MCP_PROTOCOL,
    );
  };

  const applyHistoryEndpoint = (savedEndpoint: string) => {
    const matchedPreset = testProviders?.mcp.find((item) => item.endpoint === savedEndpoint);
    const nextToken = matchedPreset?.token ?? "";
    const nextMode = matchedPreset?.mode ?? "modern";
    const nextVersion = matchedPreset?.protocolVersion ?? CURRENT_MCP_PROTOCOL;
    setEndpoint(savedEndpoint);
    setToken(nextToken);
    setMode(nextMode);
    setProtocolVersion(nextVersion);
    invalidateConnection();
    void discover(savedEndpoint, nextToken, nextMode, nextVersion);
  };

  const deleteHistoryItem = (target: string) => {
    void removeBridgeEndpoint(target).then((next) => {
      if (mountedRef.current) setHistory(next);
    });
  };

  const latestRef = useRef({
    discover,
    refreshDeviceInformation,
    activeClient,
    tools,
    activeMode,
    activeVersion,
  });
  useEffect(() => {
    latestRef.current = {
      discover,
      refreshDeviceInformation,
      activeClient,
      tools,
      activeMode,
      activeVersion,
    };
  });

  useEffect(() => {
    if (autoStartedRef.current) return;
    autoStartedRef.current = true;
    const timer = setTimeout(() => {
      if (!defaultTestMcp?.endpoint) {
        if (mountedRef.current) {
          setStatus("未配置默认 Bridge，请选择历史地址或输入 Streamable HTTP 地址。");
          setStatusTone("muted");
        }
        return;
      }
      setAutoConnecting(true);
      void latestRef.current
        .discover(
          defaultTestMcp.endpoint,
          defaultTestMcp.token ?? "",
          defaultTestMcp.mode ?? "modern",
          defaultTestMcp.protocolVersion ?? CURRENT_MCP_PROTOCOL,
        )
        .finally(() => {
          if (mountedRef.current) setAutoConnecting(false);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (refreshSignal === undefined || refreshSignal === lastRefreshRef.current) return;
    lastRefreshRef.current = refreshSignal;
    const latest = latestRef.current;
    if (latest.activeClient) {
      void latest.refreshDeviceInformation(
        latest.activeClient,
        latest.tools,
        latest.activeMode,
        latest.activeVersion,
        connectSeqRef.current,
      );
    }
  }, [refreshSignal]);

  const selectTool = (name: string) => {
    const tool = tools.find((item) => item.name === name);
    if (!tool) return;
    const defaults = defaultArguments(tool);
    const analysis = extractSimpleSchemaFields(tool);
    setSelectedToolName(tool.name);
    setArgsText(formatJson(defaults));
    setFormDraft(extractFormDraft(defaults, analysis.fields));
    setArgInputMode(analysis.fields.length > 0 && !analysis.hasComplexFields ? "form" : "json");
    setLastResult(null);
  };

  const updateFormField = (fieldName: string, value: string | boolean) => {
    const nextDraft = { ...formDraft, [fieldName]: value };
    setFormDraft(nextDraft);
    const baseObj = parseJsonObjectSafe(argsText) ?? {};
    const nextArgs = buildJsonFromForm(baseObj, schemaAnalysis.fields, nextDraft);
    setArgsText(formatJson(nextArgs));
  };

  const switchInputMode = (nextMode: "form" | "json") => {
    if (nextMode === argInputMode) return;
    if (nextMode === "form") {
      const parsed = parseJsonObjectSafe(argsText);
      if (!parsed) {
        setStatus("当前 JSON 格式无效，修正后才能切换回表单视图。");
        setStatusTone("warn");
        return;
      }
      setFormDraft(extractFormDraft(parsed, schemaAnalysis.fields));
    }
    setArgInputMode(nextMode);
  };

  const callToolDirect = async () => {
    if (!activeClient || !selectedTool) {
      setStatus("请先连接 Bridge 并选择一个工具。");
      setStatusTone("warn");
      return;
    }
    const parsed = parseJsonObjectSafe(argsText);
    if (!parsed) {
      setStatus("工具参数必须是有效的 JSON 对象。");
      setStatusTone("error");
      return;
    }
    if (isScriptExecutionTool(selectedTool.name)) {
      const details = getScriptExecutionDetails(parsed);
      const fileTool = /file/i.test(selectedTool.name);
      if (!details.script || (fileTool && !details.path)) {
        setStatus(
          fileTool
            ? "脚本文件工具需要同时提供目标路径和完整脚本文本，缺少时不会发送。"
            : "脚本工具需要提供完整脚本文本，缺少时不会发送。",
        );
        setStatusTone("error");
        return;
      }
    }

    const seq = connectSeqRef.current;
    setBusy(true);
    setStatus("");
    setLastResult(null);
    try {
      const result = await activeClient.callTool(selectedTool, parsed, activeMode, activeVersion);
      if (!mountedRef.current || connectSeqRef.current !== seq) return;
      setLastResult(result);
      const classified = classifyToolFailure(selectedTool.name, result);
      const hasError = Boolean(classified) || isRecordResultError(result);
      setStatus(
        classified
          ? classified.message
          : hasError
            ? "工具返回错误结果。"
            : `已执行 ${selectedTool.name}`,
      );
      setStatusTone(
        classified?.code === "PAIRING_REQUIRED" ? "warn" : hasError ? "error" : "ok",
      );
      if (/device[_-]?info|plugin/i.test(selectedTool.name) && !hasError) {
        emitDeviceInfo(result);
      }
    } catch (error) {
      if (!mountedRef.current || connectSeqRef.current !== seq) return;
      setStatus(error instanceof Error ? error.message : "MCP 工具调用失败。");
      setStatusTone("error");
    } finally {
      if (mountedRef.current && connectSeqRef.current === seq) {
        setBusy(false);
      }
    }
  };

  const copyResponse = async () => {
    if (lastResult === null) return;
    const ok = await copyTextToClipboard(formatJson(lastResult));
    onNotice?.(
      ok ? "已复制工具返回结果。" : "当前环境无法写入系统剪贴板，请长按文本复制。",
      ok ? "success" : "warn",
    );
  };

  if (!visible) return null;

  return (
    <View style={s.stack}>
      <StudioCard
        eyebrow="MCP CONNECTION"
        title="AutoJs6 MCP 连接与工具发现"
        subtitle="在手机打开 AutoJs6 → 抽屉/插件 → MCP 服务器；支持局域网配对与 2025-11-25 协议"
        right={
          <StatusBadge
            dot
            tone={activeClient ? "online" : autoConnecting ? "warn" : "offline"}
            label={activeClient ? "已连接" : autoConnecting ? "连接中…" : "未连接"}
          />
        }
      >
        {testProviders?.mcp.length ? (
          <Select
            label="开发测试预设"
            title="选择 Bridge 预设"
            value={activePresetId}
            options={presetOptions}
            placeholder="自定义地址（未匹配预设）"
            onChange={(id) => {
              const provider = testProviders.mcp.find((item) => item.id === id);
              if (provider) applyTestProvider(provider);
            }}
          />
        ) : null}

        <View style={s.fieldGroup}>
          <AppText style={s.label}>Streamable HTTP 地址</AppText>
          <AppTextInput
            value={endpoint}
            onChangeText={(value) => {
              setEndpoint(value);
              invalidateConnection();
            }}
            placeholder="http://192.168.1.6:9637/mcp"
            placeholderTextColor={STUDIO_COLORS.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={s.input}
          />
        </View>

        {history.length > 0 ? (
          <View style={s.historyBlock}>
            <AppText style={s.historyLabel}>最近连接（仅存地址，不保存 Token）</AppText>
            <View style={s.historyChips}>
              {history.map((item) => {
                const isCurrent = item === endpoint.trim().replace(/\/$/, "");
                return (
                  <View key={item} style={[s.historyChip, isCurrent && s.historyChipActive]}>
                    <Pressable
                      onPress={() => applyHistoryEndpoint(item)}
                      style={s.historyChipMain}
                      accessibilityRole="button"
                      accessibilityLabel={`连接到 ${item}`}
                    >
                      <Feather
                        name="clock"
                        size={12}
                        color={isCurrent ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted}
                      />
                      <AppText
                        style={[s.historyChipText, isCurrent && s.historyChipTextActive]}
                        numberOfLines={1}
                      >
                        {item.replace(/^https?:\/\//, "")}
                      </AppText>
                    </Pressable>
                    <Pressable
                      onPress={() => deleteHistoryItem(item)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`移除历史地址 ${item}`}
                      style={s.historyDeleteBtn}
                    >
                      <Feather name="x" size={12} color={STUDIO_COLORS.textMuted} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={s.fieldGroup}>
          <AppText style={s.label}>Bearer Token（可选 · 仅驻留内存）</AppText>
          <View style={s.tokenRow}>
            <AppTextInput
              value={token}
              onChangeText={(value) => {
                setToken(value);
                invalidateConnection();
              }}
              placeholder="留空表示 Bridge 无需认证"
              placeholderTextColor={STUDIO_COLORS.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!showToken}
              style={[s.input, { flex: 1 }]}
            />
            <StudioButton
              variant="ghost"
              size="md"
              icon={showToken ? "eye-off" : "eye"}
              accessibilityLabel={showToken ? "隐藏 Token" : "显示 Token"}
              onPress={() => setShowToken((prev) => !prev)}
            />
          </View>
        </View>

        {transportPreview?.requiresExplicitAck && transportPreview.warningMessage ? (
          <InlineAlert
            message={transportPreview.warningMessage}
            tone={transportPreview.hasBearerToken ? "error" : "warn"}
          />
        ) : null}

        <View style={s.connectRow}>
          <View style={s.segmented}>
            <Pressable
              onPress={() => setMode("modern")}
              style={[s.segItem, mode === "modern" && s.segItemActive]}
            >
              <AppText style={[s.segText, mode === "modern" && s.segTextActive]}>现代</AppText>
            </Pressable>
            <Pressable
              onPress={() => setMode("legacy")}
              style={[s.segItem, mode === "legacy" && s.segItemActive]}
            >
              <AppText style={[s.segText, mode === "legacy" && s.segTextActive]}>旧版</AppText>
            </Pressable>
          </View>
          <StudioButton
            variant="primary"
            size="md"
            icon={activeClient ? "refresh-cw" : "link"}
            label={activeClient ? "重新连接" : "立即连接"}
            loading={busy}
            onPress={() => void discover()}
            style={{ flex: 1 }}
          />
        </View>

        {status ? <InlineAlert message={status} tone={statusTone} /> : null}
      </StudioCard>

      {tools.length > 0 ? (
        <StudioCard
          eyebrow="MCP TOOLS"
          title="工具调用"
          subtitle={selectedTool?.description}
          right={<StatusBadge tone="accent" label={`${tools.length} 个工具`} />}
        >
          <Select
            title="选择要调用的 MCP 工具"
            value={selectedToolName || undefined}
            options={toolOptions}
            searchable
            mono
            placeholder={`搜索或选择工具（共 ${tools.length} 项）`}
            onChange={selectTool}
          />

          {selectedTool ? (
            <ToolCallCard
              tool={selectedTool}
              fields={schemaAnalysis.fields}
              hasComplexFields={schemaAnalysis.hasComplexFields}
              inputMode={argInputMode}
              argsText={argsText}
              formDraft={formDraft}
              busy={busy}
              onInputModeChange={switchInputMode}
              onArgsTextChange={setArgsText}
              onFormFieldChange={updateFormField}
              onRun={() => void callToolDirect()}
            />
          ) : null}

          {lastResult !== null ? (
            <ToolResponse result={lastResult} onCopy={() => void copyResponse()} />
          ) : null}
        </StudioCard>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: SPACE.md },
  fieldGroup: { gap: 6 },
  label: { ...TYPO.label, color: STUDIO_COLORS.textSecondary },
  input: {
    minHeight: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  tokenRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  historyBlock: { gap: 6 },
  historyLabel: { ...TYPO.caption, color: STUDIO_COLORS.textMuted },
  historyChips: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs + 2 },
  historyChip: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    maxWidth: "100%",
  },
  historyChipActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  historyChipMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 6,
    flexShrink: 1,
  },
  historyChipText: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textSecondary,
    flexShrink: 1,
  },
  historyChipTextActive: { color: STUDIO_COLORS.accent, fontWeight: "600" },
  historyDeleteBtn: { paddingRight: 8, paddingLeft: 2, paddingVertical: 6 },
  connectRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, marginTop: 2 },
  segmented: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.codeBg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    padding: 3,
  },
  segItem: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  segItemActive: { backgroundColor: STUDIO_COLORS.accentSoft },
  segText: { ...TYPO.buttonSm, color: STUDIO_COLORS.textSecondary },
  segTextActive: { color: STUDIO_COLORS.accent },
});
