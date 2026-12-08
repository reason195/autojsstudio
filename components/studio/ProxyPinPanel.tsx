import { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import type { McpSession } from "@/lib/mcp/session";
import {
  extractFlows,
  extractHistories,
  findProxypinTool,
  formatFlowTitle,
  parseMcpResult,
  type ProxypinFlow,
  type ProxypinHistory,
} from "@/lib/mcp/proxypin";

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
  session: McpSession;
  onNotice?: (message: string) => void;
};

function text(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function methodColor(method?: string): string {
  switch ((method ?? "").toUpperCase()) {
    case "GET": return C.cyan;
    case "POST": return C.lime;
    case "PUT":
    case "PATCH": return C.orange;
    case "DELETE": return C.red;
    default: return C.muted;
  }
}

export function ProxyPinPanel({ session, onNotice }: Props) {
  const [flows, setFlows] = useState<ProxypinFlow[]>([]);
  const [histories, setHistories] = useState<ProxypinHistory[]>([]);
  const [historyId, setHistoryId] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState("");
  const [statusTone, setStatusTone] = useState<"ok" | "warn" | "error">("warn");
  const [detail, setDetail] = useState<ProxypinFlow | null>(null);
  const [detailText, setDetailText] = useState("");
  const [detailBusy, setDetailBusy] = useState(false);

  const say = (message: string, tone: "ok" | "warn" | "error" = "warn") => {
    setStatus(message);
    setStatusTone(tone);
    onNotice?.(message);
  };

  const call = async (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    const tool = findProxypinTool(session.tools, name);
    if (!tool) throw new Error(`当前 Bridge 没有提供 ${name} 工具。`);
    const result = await session.client.callTool(tool, args, session.mode, session.protocolVersion);
    return parseMcpResult(result);
  };

  const proxyStatus = async () => {
    setBusy("status");
    try {
      const result = await call("get_proxy_status");
      say(`代理状态：${text(result).slice(0, 500)}`, "ok");
    } catch (error) {
      say(error instanceof Error ? error.message : "读取代理状态失败。", "error");
    } finally { setBusy(""); }
  };

  const loadHistories = async () => {
    setBusy("histories");
    try {
      const result = await call("list_histories");
      const list = extractHistories(result);
      setHistories(list);
      say(list.length ? `找到 ${list.length} 个历史会话。` : "没有历史会话。", list.length ? "ok" : "warn");
    } catch (error) {
      say(error instanceof Error ? error.message : "读取历史会话失败。", "error");
    } finally { setBusy(""); }
  };

  const loadFlows = async (mode: "live" | "search" = "live") => {
    setBusy(mode);
    try {
      const args: Record<string, unknown> = {};
      if (historyId) args.history_id = historyId;
      if (query.trim()) {
        if (mode === "search" && findProxypinTool(session.tools, "search_flows")) {
          args.keyword = query.trim();
          const result = await call("search_flows", args);
          const list = extractFlows(result);
          setFlows(list);
          say(`正文搜索完成：${list.length} 条匹配。`, "ok");
          return;
        }
        args.keyword = query.trim();
      } else {
        args.limit = 30;
      }
      const result = await call("list_flows", args);
      const list = extractFlows(result);
      setFlows(list);
      say(
        list.length
          ? `${mode === "search" ? "搜索" : "实时"}流量：${list.length} 条${historyId ? "（历史会话）" : ""}。`
          : "没有匹配的流量；请先在 ProxyPin 中触发目标请求。",
        list.length ? "ok" : "warn",
      );
    } catch (error) {
      say(error instanceof Error ? error.message : "读取流量失败。", "error");
    } finally { setBusy(""); }
  };

  const openDetail = async (flow: ProxypinFlow) => {
    setDetail(flow);
    setDetailText("");
    setDetailBusy(true);
    try {
      const args: Record<string, unknown> = { id: flow.id };
      if (historyId) args.history_id = historyId;
      const result = await call("get_flow_detail", args);
      setDetailText(text(result));
    } catch (error) {
      setDetailText(error instanceof Error ? error.message : "读取详情失败。");
    } finally { setDetailBusy(false); }
  };

  const detailAction = async (name: string, extra: Record<string, unknown> = {}) => {
    if (!detail?.id) return;
    setDetailBusy(true);
    try {
      const args: Record<string, unknown> = { id: detail.id, ...extra };
      if (historyId) args.history_id = historyId;
      const result = await call(name, args);
      setDetailText(`${name} 结果：\n${text(result)}`);
      say(`${name} 已执行。`, "ok");
    } catch (error) {
      setDetailText(error instanceof Error ? error.message : `${name} 执行失败。`);
      say(error instanceof Error ? error.message : `${name} 执行失败。`, "error");
    } finally { setDetailBusy(false); }
  };

  const clearSession = async () => {
    setBusy("clear");
    try {
      await call("clear_session");
      setFlows([]);
      say("已清空 ProxyPin 实时捕获会话。", "ok");
    } catch (error) {
      say(error instanceof Error ? error.message : "清空会话失败。", "error");
    } finally { setBusy(""); }
  };

  return (
    <>
      <View style={s.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text style={s.eyebrow}>PROXYPIN MCP</Text>
          <Text style={s.sectionTitle}>抓包工作台</Text>
        </View>
        <Text style={s.smallMuted}>{session.endpoint.replace(/^https?:\/\//, "")}</Text>
      </View>

      <View style={s.card}>
        <View style={s.actionRow}>
          <TouchableOpacity onPress={() => void proxyStatus()} disabled={Boolean(busy)} style={s.actionButton}>
            {busy === "status" ? <ActivityIndicator color={C.lime} size="small" /> : <Text style={s.actionText}>代理状态</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void loadFlows("live")} disabled={Boolean(busy)} style={s.primaryButton}>
            {busy === "live" ? <ActivityIndicator color={C.bg} size="small" /> : <Text style={s.primaryText}>实时流量</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void loadHistories()} disabled={Boolean(busy)} style={s.actionButton}>
            {busy === "histories" ? <ActivityIndicator color={C.lime} size="small" /> : <Text style={s.actionText}>历史会话</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => void clearSession()} disabled={Boolean(busy)} style={s.dangerButton}>
            {busy === "clear" ? <ActivityIndicator color={C.red} size="small" /> : <Text style={s.dangerText}>清空</Text>}
          </TouchableOpacity>
        </View>

        {histories.length ? (
          <View style={s.chipRow}>
            <TouchableOpacity onPress={() => setHistoryId(undefined)} style={[s.chip, !historyId && s.chipActive]}>
              <Text style={[s.chipText, !historyId && s.chipTextActive]}>实时</Text>
            </TouchableOpacity>
            {histories.map((item) => (
              <TouchableOpacity key={item.id} onPress={() => setHistoryId(item.id)} style={[s.chip, historyId === item.id && s.chipActive]}>
                <Text style={[s.chipText, historyId === item.id && s.chipTextActive]} numberOfLines={1}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        <View style={s.searchRow}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="按 URL 关键字筛选，或搜索正文"
            placeholderTextColor="#65766E"
            autoCapitalize="none"
            autoCorrect={false}
            style={[s.input, { flex: 1 }]}
          />
          <TouchableOpacity onPress={() => void loadFlows("search")} disabled={Boolean(busy)} style={s.searchButton}>
            {busy === "search" ? <ActivityIndicator color={C.lime} size="small" /> : <Text style={s.actionText}>搜索</Text>}
          </TouchableOpacity>
        </View>
        {status ? <Text style={[s.status, { color: statusTone === "ok" ? C.lime : statusTone === "error" ? C.red : C.orange }]}>{status}</Text> : null}
      </View>

      {flows.length ? (
        <View style={s.card}>
          <View style={s.rowBetween}>
            <Text style={s.eyebrow}>FLOWS</Text>
            <Text style={s.smallMuted}>{flows.length} 条</Text>
          </View>
          {flows.map((flow, index) => (
            <TouchableOpacity key={`${flow.id ?? index}`} onPress={() => void openDetail(flow)} style={s.flowRow}>
              <View style={s.flowTop}>
                <Text style={[s.method, { color: methodColor(flow.method) }]}>{flow.method ?? "?"}</Text>
                <Text style={[s.statusCode, { color: statusToneFor(flow.status) }]}>{flow.status ?? "-"}</Text>
              </View>
              <Text style={s.flowUrl} numberOfLines={2}>{flow.url}</Text>
              <Text style={s.flowMeta} numberOfLines={1}>
                {[flow.id ? `#${flow.id}` : "", flow.mimeType, flow.durationMs ? `${flow.durationMs} ms` : "", flow.size ? `${flow.size} B` : ""].filter(Boolean).join(" · ")}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        <View style={s.card}>
          <Text style={s.empty}>还没有流量。先在 ProxyPin 中开始抓包并触发请求，然后点“实时流量”。</Text>
        </View>
      )}

      <Modal visible={Boolean(detail)} transparent animationType="slide" onRequestClose={() => setDetail(null)}>
        <View style={s.backdrop}>
          <View style={s.modalCard}>
            <View style={s.header}>
              <View style={{ flex: 1 }}>
                <Text style={s.eyebrow}>FLOW DETAIL</Text>
                <Text style={s.modalTitle} numberOfLines={2}>{detail ? formatFlowTitle(detail) : ""}</Text>
              </View>
              <TouchableOpacity onPress={() => setDetail(null)}><Text style={s.close}>×</Text></TouchableOpacity>
            </View>
            <View style={s.actionRow}>
              <TouchableOpacity onPress={() => void detailAction("replay_flow")} disabled={detailBusy} style={s.actionButton}><Text style={s.actionText}>重放</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => void detailAction("export_flow_curl")} disabled={detailBusy} style={s.actionButton}><Text style={s.actionText}>导出 cURL</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => void detailAction("generate_code", { language: "fetch" })} disabled={detailBusy} style={s.actionButton}><Text style={s.actionText}>生成 fetch</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => void detailAction("generate_code", { language: "python" })} disabled={detailBusy} style={s.actionButton}><Text style={s.actionText}>生成 Python</Text></TouchableOpacity>
            </View>
            <ScrollView style={s.detailScroll}>
              {detailBusy ? <ActivityIndicator color={C.lime} style={{ marginTop: 12 }} /> : null}
              <Text selectable style={s.detailText}>{detailText || "加载中…"}</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function statusToneFor(status?: string | number): string {
  const code = Number(status);
  if (!Number.isFinite(code)) return C.muted;
  if (code >= 500) return C.red;
  if (code >= 400) return C.orange;
  if (code >= 300) return C.cyan;
  return C.lime;
}

const s = StyleSheet.create({
  sectionHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 8, marginBottom: 2 },
  eyebrow: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginBottom: 5 },
  sectionTitle: { color: C.text, fontSize: 18, fontWeight: "700" },
  smallMuted: { color: C.muted, fontSize: 10, lineHeight: 15, flexShrink: 1 },
  card: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 15, padding: 14, gap: 9 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  actionButton: { borderWidth: 1, borderColor: C.lime + "66", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, minHeight: 34, justifyContent: "center" },
  actionText: { color: C.lime, fontSize: 10, fontWeight: "700" },
  primaryButton: { backgroundColor: C.lime, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 34, justifyContent: "center" },
  primaryText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  dangerButton: { borderWidth: 1, borderColor: C.red + "66", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, minHeight: 34, justifyContent: "center" },
  dangerText: { color: C.red, fontSize: 10, fontWeight: "700" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
  chipActive: { borderColor: C.lime + "99", backgroundColor: C.lime + "14" },
  chipText: { color: C.muted, fontSize: 9, maxWidth: 160 },
  chipTextActive: { color: C.lime, fontWeight: "700" },
  searchRow: { flexDirection: "row", gap: 7, alignItems: "center" },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.text, fontSize: 11, minHeight: 38 },
  searchButton: { borderWidth: 1, borderColor: C.lime + "66", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, minHeight: 38, justifyContent: "center" },
  status: { fontSize: 10, lineHeight: 16 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  flowRow: { borderTopWidth: 1, borderColor: C.line, paddingVertical: 9, gap: 3 },
  flowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  method: { fontSize: 10, fontWeight: "800", fontFamily: "monospace" },
  statusCode: { fontSize: 10, fontWeight: "700", fontFamily: "monospace" },
  flowUrl: { color: C.text, fontSize: 10, lineHeight: 15 },
  flowMeta: { color: C.muted, fontSize: 9 },
  empty: { color: C.muted, fontSize: 10, lineHeight: 16 },
  backdrop: { flex: 1, justifyContent: "center", alignItems: "center", padding: 12, backgroundColor: "rgba(0,0,0,0.78)" },
  modalCard: { width: "100%", maxWidth: 620, maxHeight: "90%", backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 14, gap: 9 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  modalTitle: { color: C.text, fontWeight: "800", fontSize: 15 },
  close: { color: C.muted, fontSize: 24, paddingHorizontal: 5 },
  detailScroll: { maxHeight: 420 },
  detailText: { color: "#C7D2CA", fontFamily: "monospace", fontSize: 9, lineHeight: 14 },
});
