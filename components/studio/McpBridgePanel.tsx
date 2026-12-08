import { useMemo, useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  CURRENT_MCP_PROTOCOL,
  McpClient,
  McpClientError,
  getScriptExecutionDetails,
  getTransportSecurityInfo,
  isScriptExecutionTool,
  isWriteLikeTool,
  prepareToolAction,
  type McpRequestPreview,
  type McpTool,
  type PreparedToolAction,
  type ProtocolMode,
  type TransportSecurityInfo,
} from "@/lib/mcp/client";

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

type PendingOperation =
  | {
      kind: "discover";
      client: McpClient;
      mode: ProtocolMode;
      version: string;
      preview: McpRequestPreview;
      transportSecurity: TransportSecurityInfo;
    }
  | {
      kind: "tool";
      action: PreparedToolAction;
      transportSecurity: TransportSecurityInfo;
    };

type Props = {
  visible: boolean;
  onBridgeReady?: (ready: boolean) => void;
  onDeviceInfo?: (result: unknown) => void;
};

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

function StatusMessage({ children, tone = "muted" }: { children: string; tone?: "muted" | "warn" | "error" }) {
  const color = tone === "error" ? C.red : tone === "warn" ? C.orange : C.muted;
  return <Text style={[styles.status, { color }]}>{children}</Text>;
}

function ReviewModal({
  pending,
  busy,
  acknowledgedTransportKey,
  onAcknowledgeTransport,
  onCancel,
  onConfirm,
}: {
  pending: PendingOperation | null;
  busy: boolean;
  acknowledgedTransportKey: string | null;
  onAcknowledgeTransport: (key: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [httpConfirmed, setHttpConfirmed] = useState(false);
  if (!pending) return null;
  const preview = pending.kind === "discover" ? pending.preview : pending.action.preview;
  const tool = pending.kind === "tool" ? pending.action.tool : undefined;
  const scriptRun = tool ? isScriptExecutionTool(tool.name) : false;
  const scriptDetails = pending.kind === "tool" && scriptRun
    ? getScriptExecutionDetails(pending.action.args)
    : undefined;
  const sideEffect = tool ? isWriteLikeTool(tool.name) : false;
  const needsTransportAck =
    pending.transportSecurity.requiresExplicitAck &&
    acknowledgedTransportKey !== pending.transportSecurity.connectionKey;
  const confirmBlocked = busy || (needsTransportAck && !httpConfirmed);
  const title = pending.kind === "discover" ? "确认发现 MCP 工具" : scriptRun ? "确认执行脚本工具" : "确认 MCP 工具调用";
  const confirmLabel = pending.kind === "discover"
    ? "确认并请求工具清单"
    : scriptRun
      ? "确认并调用脚本执行工具"
      : "确认并调用此工具";

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>EXPLICIT CONFIRMATION</Text>
              <Text style={styles.modalTitle}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onCancel} accessibilityLabel="关闭确认">
              <Text style={styles.close}>×</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.reviewScroll} contentContainerStyle={{ gap: 12 }}>
            <View style={styles.reviewField}>
              <Text style={styles.reviewLabel}>Bridge 地址</Text>
              <Text selectable style={styles.reviewValue}>{preview.endpoint}</Text>
            </View>
            <View style={styles.reviewField}>
              <Text style={styles.reviewLabel}>MCP 方法 / 工具名</Text>
              <Text selectable style={styles.mono}>{preview.operation}{preview.toolName ? ` · ${preview.toolName}` : ""}</Text>
            </View>
            {needsTransportAck && pending.transportSecurity.warningMessage ? (
              <View style={[styles.safetyNotice, { borderColor: C.red + "99" }]}>
                <Text style={[styles.safetyTitle, { color: C.red }]}>不安全传输确认（HTTP 明文）</Text>
                <Text style={styles.safetyText}>{pending.transportSecurity.warningMessage}</Text>
                <TouchableOpacity
                  onPress={() => setHttpConfirmed((prev) => !prev)}
                  style={[styles.choice, httpConfirmed && styles.choiceActive, { marginTop: 4 }]}
                >
                  <Text style={[styles.choiceText, httpConfirmed && styles.choiceTextActive]}>
                    {httpConfirmed
                      ? "☑ 已确认：我信任此 HTTP 地址并接受明文传输风险"
                      : "☐ 勾选以确认：我信任此 HTTP 地址并接受明文传输风险"}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
            {sideEffect ? (
              <View style={[styles.safetyNotice, { borderColor: C.orange + "88" }]}>
                <Text style={[styles.safetyTitle, { color: C.orange }]}>可能产生设备写入或外部副作用</Text>
                <Text style={styles.safetyText}>请逐项核对完整参数。只有确认后才会发送本次调用。</Text>
              </View>
            ) : null}
            {scriptRun && scriptDetails ? (
              <>
                <View style={[styles.safetyNotice, { borderColor: C.red + "88" }]}>
                  <Text style={[styles.safetyTitle, { color: C.red }]}>脚本将由 Bridge 执行</Text>
                  <Text style={styles.reviewLabel}>目标路径</Text>
                  <Text selectable style={styles.mono}>{scriptDetails.path}</Text>
                  <Text style={[styles.reviewLabel, { marginTop: 9 }]}>完整脚本正文</Text>
                  <Text selectable style={styles.scriptText}>{scriptDetails.script}</Text>
                </View>
              </>
            ) : null}
            <View style={styles.reviewField}>
              <Text style={styles.reviewLabel}>完整参数 JSON</Text>
              <Text selectable style={styles.json}>{preview.parameterJson}</Text>
            </View>
            <View style={styles.reviewField}>
              <Text style={styles.reviewLabel}>HTTP headers（认证值隐藏）</Text>
              <Text selectable style={styles.json}>{format(preview.headers)}</Text>
            </View>
            {preview.requestBodies.map((request, index) => (
              <View key={`${request.title}-${index}`} style={styles.reviewField}>
                <Text style={styles.reviewLabel}>{request.title}</Text>
                <Text selectable style={styles.json}>{request.body}</Text>
              </View>
            ))}
          </ScrollView>
          <View style={styles.modalActions}>
            <TouchableOpacity
              disabled={busy}
              onPress={() => {
                setHttpConfirmed(false);
                onCancel();
              }}
              style={styles.cancelButton}
            >
              <Text style={styles.cancelText}>取消，不发送请求</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={confirmBlocked}
              onPress={() => {
                if (needsTransportAck) {
                  onAcknowledgeTransport(pending.transportSecurity.connectionKey);
                }
                setHttpConfirmed(false);
                onConfirm();
              }}
              style={[
                styles.confirmButton,
                scriptRun && { backgroundColor: C.red },
                confirmBlocked && { opacity: 0.45 },
              ]}
            >
              <Text style={styles.confirmText}>{busy ? "请求中…" : confirmLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function McpBridgePanel({ visible, onBridgeReady, onDeviceInfo }: Props) {
  const [endpoint, setEndpoint] = useState("");
  const [token, setToken] = useState("");
  const [mode, setMode] = useState<ProtocolMode>("modern");
  const [protocolVersion, setProtocolVersion] = useState(CURRENT_MCP_PROTOCOL);
  const [supportedVersions, setSupportedVersions] = useState<string[]>([]);
  const [activeClient, setActiveClient] = useState<McpClient | null>(null);
  const [activeMode, setActiveMode] = useState<ProtocolMode>("modern");
  const [activeVersion, setActiveVersion] = useState(CURRENT_MCP_PROTOCOL);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [selectedToolName, setSelectedToolName] = useState("");
  const [argsText, setArgsText] = useState("{}");
  const [pending, setPending] = useState<PendingOperation | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [statusTone, setStatusTone] = useState<"muted" | "warn" | "error">("muted");
  const [lastResult, setLastResult] = useState<unknown>(null);
  const [acknowledgedTransportKey, setAcknowledgedTransportKey] = useState<string | null>(null);

  const selectedTool = useMemo(() => tools.find((tool) => tool.name === selectedToolName), [tools, selectedToolName]);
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
    setAcknowledgedTransportKey(null);
    onBridgeReady?.(false);
  };

  const createClient = () => new McpClient({ endpoint, bearerToken: token });

  const prepareDiscovery = () => {
    try {
      const transportSecurity = getTransportSecurityInfo(endpoint, token);
      const client = createClient();
      const preview = client.previewDiscovery(mode, protocolVersion);
      setPending({ kind: "discover", client, mode, version: protocolVersion, preview, transportSecurity });
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Bridge 地址无效。");
      setStatusTone("error");
    }
  };

  const prepareToolCall = () => {
    if (!activeClient || !selectedTool) {
      setStatus("请先确认 Bridge 工具清单，再选择一个工具。");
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
    try {
      const transportSecurity = getTransportSecurityInfo(endpoint, token);
      const action = prepareToolAction(activeClient, selectedTool, parsed as Record<string, unknown>, activeMode, activeVersion);
      setPending({ kind: "tool", action, transportSecurity });
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "无法准备工具调用。");
      setStatusTone("error");
    }
  };

  const cancelPending = () => {
    if (pending?.kind === "tool") pending.action.cancel();
    setPending(null);
  };

  const confirmPending = async () => {
    if (!pending || busy) return;
    const operation = pending;
    setBusy(true);
    setStatus("");
    try {
      if (operation.kind === "discover") {
        const discovered = await operation.client.listTools(operation.mode, operation.version);
        setActiveClient(operation.client);
        setActiveMode(operation.mode);
        setActiveVersion(operation.version);
        setTools(discovered);
        setSelectedToolName("");
        setLastResult(null);
        setSupportedVersions([]);
        setStatus(`Bridge 已响应；发现 ${discovered.length} 个可调用工具。设备运行状态仍需查看对应工具结果。`);
        setStatusTone("muted");
        onBridgeReady?.(true);
      } else {
        const result = await operation.action.confirm();
        setLastResult(result);
        const toolName = operation.action.tool.name;
        setStatus(isRecordResultError(result) ? "工具已返回错误结果，请核对响应内容。" : "工具调用已返回；是否成功须以 Bridge 结果为准。" );
        setStatusTone(isRecordResultError(result) ? "error" : "muted");
        if (/^(?:get[_-])?device[_-]?info$/i.test(toolName) && !isRecordResultError(result)) onDeviceInfo?.(result);
      }
    } catch (error) {
      if (error instanceof McpClientError) {
        if (error.supportedVersions) {
          const modern = error.supportedVersions.filter((version) => version.startsWith("2026-"));
          setSupportedVersions(modern);
        }
        const legacyHint = error.legacyCompatible
          ? "服务端可能使用旧版初始化协议；请显式切换到 2025-11-25 后再次确认。"
          : "";
        setStatus(`${error.message}${legacyHint ? ` ${legacyHint}` : ""}`);
      } else {
        setStatus(error instanceof Error ? error.message : "MCP Bridge 请求失败。");
      }
      setStatusTone("error");
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  if (!visible) return null;

  return (
    <>
      <View style={styles.sectionHead}>
        <View>
          <Text style={styles.eyebrow}>DEVICE BRIDGE</Text>
          <Text style={styles.sectionTitle}>MCP 工具与设备</Text>
        </View>
        <Text style={styles.smallMuted}>{activeClient ? "Bridge 已响应" : "未连接"}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>AutoJs6 MCP Bridge · Streamable HTTP 地址</Text>
        <TextInput
          value={endpoint}
          onChangeText={(value) => { setEndpoint(value); invalidateConnection(); }}
          placeholder="http://AutoJs6 Bridge 主机:端口/mcp"
          placeholderTextColor="#65766E"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={styles.input}
        />
        <Text style={styles.label}>Bearer token（可选，仅保存在本页内存）</Text>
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
        <Text style={styles.smallMuted}>填入 AutoJs6 端 Bridge 地址与可选 token。推荐优先使用 HTTPS；连接/发现不会自动调用工具，每次调用仍须单独确认。浏览器访问局域网 Bridge 还受 CORS 与网络策略限制；token 仅保存在本页内存，不会发送到 AI 服务。</Text>
        {transportPreview?.requiresExplicitAck && transportPreview.warningMessage ? (
          <StatusMessage tone={transportPreview.hasBearerToken ? "error" : "warn"}>
            {transportPreview.warningMessage}
          </StatusMessage>
        ) : null}
        <Text style={[styles.label, { marginTop: 14 }]}>协议模式</Text>
        <View style={styles.choiceRow}>
          <TouchableOpacity onPress={() => { setMode("modern"); setProtocolVersion(CURRENT_MCP_PROTOCOL); }} style={[styles.choice, mode === "modern" && styles.choiceActive]}>
            <Text style={[styles.choiceText, mode === "modern" && styles.choiceTextActive]}>现代 · {protocolVersion}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMode("legacy")} style={[styles.choice, mode === "legacy" && styles.choiceActive]}>
            <Text style={[styles.choiceText, mode === "legacy" && styles.choiceTextActive]}>旧版 initialize</Text>
          </TouchableOpacity>
        </View>
        {supportedVersions.length ? (
          <View style={styles.versionBox}>
            <Text style={styles.smallMuted}>服务端列出的现代协议版本（选中后重新预览并确认）</Text>
            <View style={styles.choiceRow}>
              {supportedVersions.map((version) => (
                <TouchableOpacity key={version} onPress={() => { setMode("modern"); setProtocolVersion(version); }} style={[styles.choice, mode === "modern" && protocolVersion === version && styles.choiceActive]}>
                  <Text style={[styles.choiceText, mode === "modern" && protocolVersion === version && styles.choiceTextActive]}>{version}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : null}
        {mode === "legacy" ? <StatusMessage tone="warn">旧版发现会先发送 initialize，之后发送 initialized notification 和 tools/list；三条请求会在确认页完整展示。</StatusMessage> : null}
        <TouchableOpacity onPress={prepareDiscovery} style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>预览并确认工具发现 ↗</Text>
        </TouchableOpacity>
      </View>

      {status ? <StatusMessage tone={statusTone}>{status}</StatusMessage> : null}

      {tools.length ? (
        <View style={styles.card}>
          <View style={styles.sectionHead}>
            <View><Text style={styles.eyebrow}>DISCOVERED TOOLS</Text><Text style={styles.sectionTitle}>工具清单</Text></View>
            <Text style={styles.smallMuted}>{tools.length} 项</Text>
          </View>
          <Text style={styles.smallMuted}>工具名称、描述和 schema 来自 Bridge，均按不可信数据展示；不会交给 AI 自动执行。</Text>
          {tools.map((tool) => (
            <TouchableOpacity key={tool.name} onPress={() => { setSelectedToolName(tool.name); setArgsText(format(defaultArguments(tool))); setLastResult(null); }} style={[styles.toolRow, selectedToolName === tool.name && styles.toolRowActive]}>
              <Text style={styles.toolName}>{tool.name}</Text>
              <Text style={styles.toolDescription}>{tool.description || "未提供描述"}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {selectedTool ? (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>PARAMETERS · {selectedTool.name}</Text>
          <Text style={styles.smallMuted}>编辑将发送的参数 JSON；缺少 schema 必填字段时 Bridge 可能拒绝。</Text>
          <TextInput value={argsText} onChangeText={setArgsText} multiline autoCapitalize="none" autoCorrect={false} spellCheck={false} style={styles.jsonInput} />
          {isWriteLikeTool(selectedTool.name) ? <StatusMessage tone="warn">该工具名称可能产生写入或外部副作用；确认页会再次突出显示完整 payload。</StatusMessage> : null}
          <TouchableOpacity onPress={prepareToolCall} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>检查参数并打开逐次确认</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {lastResult !== null ? (
        <View style={styles.card}>
          <Text style={styles.eyebrow}>BRIDGE RESPONSE</Text>
          <Text style={styles.json}>{format(lastResult)}</Text>
        </View>
      ) : null}

      <View style={styles.safetyNotice}>
        <Text style={styles.safetyTitle}>原生能力边界</Text>
        <Text style={styles.safetyText}>此 Expo 客户端不会直接访问 Android SAF、悬浮窗或 AutoJs6 Rhino。真实读写/运行结果取决于已部署并授权的 Bridge，并须按每次请求返回核验。</Text>
      </View>

      <ReviewModal
        pending={pending}
        busy={busy}
        acknowledgedTransportKey={acknowledgedTransportKey}
        onAcknowledgeTransport={setAcknowledgedTransportKey}
        onCancel={cancelPending}
        onConfirm={confirmPending}
      />
    </>
  );
}

function isRecordResultError(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && "isError" in value && (value as { isError?: unknown }).isError === true);
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 15, padding: 14, gap: 9 },
  sectionHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 4 },
  eyebrow: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginBottom: 5 },
  sectionTitle: { color: C.text, fontSize: 17, fontWeight: "700" },
  smallMuted: { color: C.muted, fontSize: 10, lineHeight: 15 },
  label: { color: C.muted, fontSize: 10, fontWeight: "700" },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, color: C.text, fontSize: 12 },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  choice: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  choiceActive: { borderColor: C.lime + "99", backgroundColor: C.lime + "14" },
  choiceText: { color: C.muted, fontSize: 10 },
  choiceTextActive: { color: C.lime, fontWeight: "700" },
  versionBox: { gap: 8, borderTopWidth: 1, borderColor: C.line, paddingTop: 10 },
  primaryButton: { alignSelf: "flex-start", backgroundColor: C.lime, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 10, marginTop: 4 },
  primaryButtonText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  status: { backgroundColor: C.panel2, borderWidth: 1, borderColor: C.line, borderRadius: 9, padding: 10, fontSize: 10, lineHeight: 16 },
  toolRow: { borderTopWidth: 1, borderColor: C.line, paddingVertical: 10, gap: 4 },
  toolRowActive: { backgroundColor: C.panel2, paddingHorizontal: 8, borderRadius: 8, borderTopWidth: 0 },
  toolName: { color: C.lime, fontSize: 12, fontWeight: "700", fontFamily: "monospace" },
  toolDescription: { color: C.muted, fontSize: 10, lineHeight: 15 },
  jsonInput: { minHeight: 120, maxHeight: 240, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, color: C.text, fontFamily: "monospace", fontSize: 10, lineHeight: 15, textAlignVertical: "top" },
  json: { color: "#C7D2CA", fontFamily: "monospace", fontSize: 9, lineHeight: 14, flexWrap: "wrap" },
  safetyNotice: { backgroundColor: C.panel2, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 11, gap: 5 },
  safetyTitle: { color: C.lime, fontSize: 11, fontWeight: "800" },
  safetyText: { color: C.muted, fontSize: 10, lineHeight: 15 },
  modalBackdrop: { flex: 1, justifyContent: "center", alignItems: "center", padding: 12, backgroundColor: "rgba(0,0,0,0.78)" },
  modalCard: { width: "100%", maxWidth: 620, maxHeight: "92%", backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 14 },
  modalHeader: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  modalTitle: { color: C.text, fontWeight: "800", fontSize: 17 },
  close: { color: C.muted, fontSize: 24, paddingHorizontal: 5 },
  reviewScroll: { flexGrow: 0, maxHeight: "75%" },
  reviewField: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 9, padding: 9, gap: 6 },
  reviewLabel: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 0.5 },
  reviewValue: { color: C.text, fontSize: 11, lineHeight: 17 },
  mono: { color: C.lime, fontFamily: "monospace", fontSize: 10, lineHeight: 15 },
  scriptText: { color: C.text, fontFamily: "monospace", fontSize: 9, lineHeight: 14 },
  modalActions: { flexDirection: "row", gap: 8, justifyContent: "flex-end", marginTop: 11 },
  cancelButton: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 11 },
  cancelText: { color: C.muted, fontSize: 10, fontWeight: "700" },
  confirmButton: { backgroundColor: C.lime, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 11 },
  confirmText: { color: C.bg, fontSize: 10, fontWeight: "800" },
});
