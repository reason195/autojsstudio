import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  CURRENT_MCP_PROTOCOL,
  LEGACY_MCP_PROTOCOL,
  McpClient,
  McpClientError,
  getScriptExecutionDetails,
  getTransportSecurityInfo,
  isScriptExecutionTool,
  isWriteLikeTool,
  type McpTool,
  type ProtocolMode,
} from "@/lib/mcp/client";
import type { McpSession } from "@/lib/mcp/session";
import { findDeviceInfoTool, findPluginTool } from "@/lib/mcp/device-info";
import {
  getTestProviders,
  type TestMcpProvider,
} from "@/lib/dev/test-providers";

const C = {
  bg: "#09100E",
  panel: "#111B18",
  panel2: "#17231F",
  line: "#263630",
  lime: "#C6F36A",
  text: "#F2F5EF",
  muted: "#96A69D",
  cyan: "#79D6C8",
  orange: "#F3B66D",
  red: "#FF8379",
};

type Props = {
  visible: boolean;
  refreshSignal?: number;
  onBridgeReady?: (ready: boolean) => void;
  onDeviceInfo?: (result: unknown) => void;
  onSessionChanged?: (session: McpSession | null) => void;
};

const testProviders = getTestProviders();
const defaultTestMcp =
  testProviders?.mcp.find((provider) => provider.default) ?? testProviders?.mcp[0];

function format(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function defaultArguments(tool: McpTool): Record<string, unknown> {
  const schema = tool.inputSchema;
  const properties = schema.properties && typeof schema.properties === "object"
    ? schema.properties as Record<string, unknown>
    : {};
  const required = Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : [];
  const result: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(properties)) {
    if (!required.includes(key) || !raw || typeof raw !== "object") continue;
    const field = raw as Record<string, unknown>;
    if (field.default !== undefined) result[key] = field.default;
    else if (field.type === "string") result[key] = "";
    else if (field.type === "integer" || field.type === "number") result[key] = 0;
    else if (field.type === "boolean") result[key] = false;
    else if (field.type === "array") result[key] = [];
    else if (field.type === "object") result[key] = {};
  }
  return result;
}

function isRecordResultError(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && "isError" in value && (value as { isError?: unknown }).isError === true);
}

function StatusMessage({ children, tone = "muted" }: { children: string; tone?: "muted" | "warn" | "error" | "ok" }) {
  const color = tone === "error" ? C.red : tone === "warn" ? C.orange : tone === "ok" ? C.lime : C.muted;
  return <Text style={[styles.status, { color }]}>{children}</Text>;
}

type DiscoveryOutcome = {
  client: McpClient;
  tools: McpTool[];
  mode: ProtocolMode;
  protocolVersion: string;
};

export function McpBridgePanel({
  visible,
  refreshSignal,
  onBridgeReady,
  onDeviceInfo,
  onSessionChanged,
}: Props) {
  const [endpoint, setEndpoint] = useState(defaultTestMcp?.endpoint ?? "");
  const [token, setToken] = useState(defaultTestMcp?.token ?? "");
  const [mode, setMode] = useState<ProtocolMode>(defaultTestMcp?.mode ?? "modern");
  const [protocolVersion, setProtocolVersion] = useState(
    defaultTestMcp?.protocolVersion ?? CURRENT_MCP_PROTOCOL,
  );
  const [activeClient, setActiveClient] = useState<McpClient | null>(null);
  const [activeMode, setActiveMode] = useState<ProtocolMode>("modern");
  const [activeVersion, setActiveVersion] = useState(CURRENT_MCP_PROTOCOL);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [selectedToolName, setSelectedToolName] = useState("");
  const [toolFilter, setToolFilter] = useState("");
  const [argsText, setArgsText] = useState("{}");
  const [busy, setBusy] = useState(false);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const [status, setStatus] = useState("");
  const [statusTone, setStatusTone] = useState<"muted" | "warn" | "error" | "ok">("muted");
  const [lastResult, setLastResult] = useState<unknown>(null);
  const [pluginsRefreshing, setPluginsRefreshing] = useState(false);
  const autoStartedRef = useRef(false);
  const lastRefreshRef = useRef(refreshSignal ?? 0);

  const selectedTool = useMemo(() => tools.find((tool) => tool.name === selectedToolName), [tools, selectedToolName]);
  const filteredTools = useMemo(() => {
    const query = toolFilter.trim().toLowerCase();
    if (!query) return tools;
    return tools.filter(
      (tool) =>
        tool.name.toLowerCase().includes(query) ||
        (tool.description ?? "").toLowerCase().includes(query),
    );
  }, [tools, toolFilter]);
  const transportPreview = useMemo(() => {
    if (!endpoint.trim()) return null;
    try {
      return getTransportSecurityInfo(endpoint, token);
    } catch {
      return null;
    }
  }, [endpoint, token]);

  const invalidateConnection = () => {
    setActiveClient(null);
    setTools([]);
    setSelectedToolName("");
    setLastResult(null);
    onBridgeReady?.(false);
    onSessionChanged?.(null);
  };

  const applyTestProvider = (provider: TestMcpProvider) => {
    setEndpoint(provider.endpoint);
    setToken(provider.token ?? "");
    setMode(provider.mode ?? "modern");
    setProtocolVersion(provider.protocolVersion ?? CURRENT_MCP_PROTOCOL);
    invalidateConnection();
    setStatus(`已选择预设：${provider.name}，正在自动连接…`);
    setStatusTone("muted");
    void discover(provider.endpoint, provider.token ?? "", provider.mode ?? "modern", provider.protocolVersion ?? CURRENT_MCP_PROTOCOL);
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
    setBusy(true);
    setStatus("");
    try {
      const attempt = async (attemptMode: ProtocolMode, version: string): Promise<DiscoveryOutcome | null> => {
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
          error instanceof McpClientError &&
          (error.legacyCompatible || preferredMode === "modern");
        if (!legacyPossible) throw error;
        outcome = await attempt("legacy", LEGACY_MCP_PROTOCOL);
      }
      if (!outcome) return null;

      setActiveClient(outcome.client);
      setActiveMode(outcome.mode);
      setActiveVersion(
        outcome.mode === "legacy" ? LEGACY_MCP_PROTOCOL : outcome.protocolVersion,
      );
      setTools(outcome.tools);
      setSelectedToolName("");
      setLastResult(null);
      setMode(outcome.mode);
      setProtocolVersion(outcome.mode === "legacy" ? LEGACY_MCP_PROTOCOL : outcome.protocolVersion);
      setStatus(`Bridge 已连接；发现 ${outcome.tools.length} 个工具。`);
      setStatusTone("ok");
      onBridgeReady?.(true);
      onSessionChanged?.({
        client: outcome.client,
        tools: outcome.tools,
        mode: outcome.mode,
        protocolVersion:
          outcome.mode === "legacy" ? LEGACY_MCP_PROTOCOL : outcome.protocolVersion,
        endpoint: outcome.client.endpoint,
      });
      void refreshDeviceInformation(outcome.client, outcome.tools, outcome.mode, outcome.protocolVersion);
      return outcome;
    } catch (error) {
      const message = error instanceof McpClientError
        ? error.message
        : error instanceof Error
          ? error.message
          : "MCP Bridge 请求失败。";
      setStatus(`连接失败：${message}`);
      setStatusTone("error");
      onBridgeReady?.(false);
      onSessionChanged?.(null);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const refreshDeviceInformation = async (
    client: McpClient,
    availableTools: McpTool[],
    currentMode: ProtocolMode,
    currentVersion: string,
  ) => {
    const candidates = [findDeviceInfoTool(availableTools), findPluginTool(availableTools)].filter(Boolean) as McpTool[];
    if (!candidates.length) {
      setStatus("已连接；Bridge 没有提供 device_info 或插件清单工具，插件状态保持未知。");
      setStatusTone("warn");
      return;
    }
    setPluginsRefreshing(true);
    try {
      for (const tool of candidates) {
        try {
          const result = await client.callTool(tool, {}, currentMode, currentVersion);
          onDeviceInfo?.(result);
        } catch {
          // A read-only probe is best-effort; keep the connection usable.
        }
      }
    } finally {
      setPluginsRefreshing(false);
    }
  };

  useEffect(() => {
    if (autoStartedRef.current) return;
    autoStartedRef.current = true;
    const timer = setTimeout(() => {
      if (!defaultTestMcp?.endpoint) {
        setStatus("未配置默认 Bridge。请选择预设或填写地址。");
        setStatusTone("muted");
        return;
      }
      setAutoConnecting(true);
      void discover(
        defaultTestMcp.endpoint,
        defaultTestMcp.token ?? "",
        defaultTestMcp.mode ?? "modern",
        defaultTestMcp.protocolVersion ?? CURRENT_MCP_PROTOCOL,
      ).finally(() => setAutoConnecting(false));
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (refreshSignal === undefined) return;
    if (refreshSignal === lastRefreshRef.current) return;
    lastRefreshRef.current = refreshSignal;
    if (activeClient) {
      void refreshDeviceInformation(activeClient, tools, activeMode, activeVersion);
    }
  }, [refreshSignal]);

  const callToolDirect = async () => {
    if (!activeClient || !selectedTool) {
      setStatus("请先连接 Bridge 并选择一个工具。");
      setStatusTone("warn");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(argsText);
    } catch {
      setStatus("参数必须是有效 JSON。");
      setStatusTone("error");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setStatus("工具参数必须是 JSON 对象。");
      setStatusTone("error");
      return;
    }
    if (isScriptExecutionTool(selectedTool.name)) {
      const details = getScriptExecutionDetails(parsed as Record<string, unknown>);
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

    setBusy(true);
    setStatus("");
    setLastResult(null);
    try {
      const result = await activeClient.callTool(
        selectedTool,
        parsed as Record<string, unknown>,
        activeMode,
        activeVersion,
      );
      setLastResult(result);
      setStatus(isRecordResultError(result) ? "工具返回错误结果。" : "工具调用完成。");
      setStatusTone(isRecordResultError(result) ? "error" : "ok");
      if (/device[_-]?info|plugin/i.test(selectedTool.name) && !isRecordResultError(result)) {
        onDeviceInfo?.(result);
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "MCP 工具调用失败。");
      setStatusTone("error");
    } finally {
      setBusy(false);
    }
  };

  if (!visible) return null;

  return (
    <>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>DEVICE BRIDGE</Text>
          <Text style={styles.sectionTitle}>MCP 连接与工具</Text>
        </View>
        <Text style={styles.smallMuted}>
          {activeClient ? "已连接" : autoConnecting ? "自动连接中…" : "未连接"}
        </Text>
      </View>

      <View style={styles.card}>
        {testProviders?.mcp.length ? (
          <View style={styles.presetBox}>
            <Text style={styles.label}>Bridge 预设</Text>
            <View style={styles.choiceRow}>
              {testProviders.mcp.map((provider) => (
                <TouchableOpacity
                  key={provider.id}
                  onPress={() => applyTestProvider(provider)}
                  style={[
                    styles.choice,
                    endpoint === provider.endpoint && styles.choiceActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.choiceText,
                      endpoint === provider.endpoint && styles.choiceTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {provider.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : null}
        <Text style={styles.label}>Streamable HTTP 地址</Text>
        <TextInput
          value={endpoint}
          onChangeText={(value) => { setEndpoint(value); invalidateConnection(); }}
          placeholder="http://192.168.1.6:9637/mcp"
          placeholderTextColor="#65766E"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={styles.input}
        />
        <Text style={styles.label}>Bearer token（可选）</Text>
        <TextInput
          value={token}
          onChangeText={(value) => { setToken(value); invalidateConnection(); }}
          placeholder="留空表示 Bridge 不需要认证"
          placeholderTextColor="#65766E"
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          style={styles.input}
        />
        {transportPreview?.requiresExplicitAck && transportPreview.warningMessage ? (
          <StatusMessage tone={transportPreview.hasBearerToken ? "error" : "warn"}>
            {transportPreview.warningMessage}
          </StatusMessage>
        ) : null}
        <View style={styles.choiceRow}>
          <TouchableOpacity onPress={() => setMode("modern")} style={[styles.choice, mode === "modern" && styles.choiceActive]}>
            <Text style={[styles.choiceText, mode === "modern" && styles.choiceTextActive]}>现代</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMode("legacy")} style={[styles.choice, mode === "legacy" && styles.choiceActive]}>
            <Text style={[styles.choiceText, mode === "legacy" && styles.choiceTextActive]}>旧版 initialize</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void discover()} disabled={busy} style={styles.primaryChoice}>
            {busy ? <ActivityIndicator color={C.bg} size="small" /> : <Text style={styles.primaryChoiceText}>{activeClient ? "重新连接" : "立即连接"}</Text>}
          </TouchableOpacity>
        </View>
        <Text style={styles.smallMuted}>
          连接后自动读取工具清单和设备信息；调用工具不再逐次确认。发现与读取不会修改设备。
        </Text>
      </View>

      {status ? <StatusMessage tone={statusTone}>{status}</StatusMessage> : null}

      {activeClient ? (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>PLUGIN PROBE</Text>
              <Text style={styles.cardTitle}>设备信息与插件</Text>
            </View>
            <TouchableOpacity
              onPress={() => void refreshDeviceInformation(activeClient, tools, activeMode, activeVersion)}
              disabled={pluginsRefreshing}
              style={styles.secondaryButton}
            >
              {pluginsRefreshing ? <ActivityIndicator color={C.lime} size="small" /> : <Text style={styles.secondaryText}>刷新状态</Text>}
            </TouchableOpacity>
          </View>
          <Text style={styles.smallMuted}>
            只有 Bridge 明确返回插件字段时才会更新插件清单；没有返回时保持“未知”，不会猜测。
          </Text>
        </View>
      ) : null}

      {tools.length ? (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.eyebrow}>DISCOVERED TOOLS</Text>
            <Text style={styles.smallMuted}>{filteredTools.length}/{tools.length} 项</Text>
          </View>
          <TextInput
            value={toolFilter}
            onChangeText={setToolFilter}
            placeholder="搜索工具名或描述"
            placeholderTextColor="#65766E"
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          {filteredTools.map((tool) => (
            <TouchableOpacity key={tool.name} onPress={() => { setSelectedToolName(tool.name); setArgsText(format(defaultArguments(tool))); setLastResult(null); }} style={[styles.toolRow, selectedToolName === tool.name && styles.toolRowActive]}>
              <Text style={styles.toolName}>{tool.name}</Text>
              <Text style={styles.toolDescription} numberOfLines={2}>{tool.description || "未提供描述"}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {selectedTool ? (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>PARAMETERS · {selectedTool.name}</Text>
          <TextInput value={argsText} onChangeText={setArgsText} multiline autoCapitalize="none" autoCorrect={false} spellCheck={false} style={styles.jsonInput} />
          {isWriteLikeTool(selectedTool.name) ? <StatusMessage tone="warn">该工具可能产生写入或外部副作用，执行后无法自动撤销。</StatusMessage> : null}
          <TouchableOpacity onPress={() => void callToolDirect()} disabled={busy} style={styles.primaryButton}>
            {busy ? <ActivityIndicator color={C.bg} /> : <Text style={styles.primaryButtonText}>执行此工具</Text>}
          </TouchableOpacity>
        </View>
      ) : null}

      {lastResult !== null ? (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>BRIDGE RESPONSE</Text>
          <ScrollView style={{ maxHeight: 260 }}>
            <Text selectable style={styles.json}>{format(lastResult)}</Text>
          </ScrollView>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 15, padding: 14, gap: 9 },
  presetBox: { backgroundColor: C.panel2, borderColor: C.line, borderWidth: 1, borderRadius: 10, padding: 10, gap: 8 },
  sectionHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 4, gap: 8 },
  eyebrow: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginBottom: 5 },
  sectionTitle: { color: C.text, fontSize: 17, fontWeight: "700" },
  cardTitle: { color: C.text, fontSize: 15, fontWeight: "700" },
  smallMuted: { color: C.muted, fontSize: 10, lineHeight: 15, flexShrink: 1 },
  label: { color: C.muted, fontSize: 10, fontWeight: "700" },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, color: C.text, fontSize: 12 },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, alignItems: "center" },
  choice: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, maxWidth: "100%" },
  choiceActive: { borderColor: C.lime + "99", backgroundColor: C.lime + "14" },
  choiceText: { color: C.muted, fontSize: 10, flexShrink: 1 },
  choiceTextActive: { color: C.lime, fontWeight: "700" },
  primaryChoice: { backgroundColor: C.lime, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  primaryChoiceText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  primaryButton: { alignSelf: "flex-start", backgroundColor: C.lime, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 10, marginTop: 4, minWidth: 120, alignItems: "center" },
  primaryButtonText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  secondaryButton: { borderWidth: 1, borderColor: C.lime + "66", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  secondaryText: { color: C.lime, fontSize: 10, fontWeight: "700" },
  status: { backgroundColor: C.panel2, borderWidth: 1, borderColor: C.line, borderRadius: 9, padding: 10, fontSize: 10, lineHeight: 16 },
  toolRow: { borderTopWidth: 1, borderColor: C.line, paddingVertical: 10, gap: 4 },
  toolRowActive: { backgroundColor: C.panel2, paddingHorizontal: 8, borderRadius: 8, borderTopWidth: 0 },
  toolName: { color: C.lime, fontSize: 12, fontWeight: "700", fontFamily: "monospace" },
  toolDescription: { color: C.muted, fontSize: 10, lineHeight: 15 },
  jsonInput: { minHeight: 110, maxHeight: 220, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, color: C.text, fontFamily: "monospace", fontSize: 10, lineHeight: 15, textAlignVertical: "top" },
  json: { color: "#C7D2CA", fontFamily: "monospace", fontSize: 9, lineHeight: 14, flexWrap: "wrap" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
});
