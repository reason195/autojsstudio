import { Feather } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import { SheetModal } from "@/components/ui/sheet-modal";
import { StatusBadge, type StatusBadgeTone } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { Block, BlockType } from "@/lib/autojs/models";
import {
  buildAutoJsHttpRequestBlock,
  extractFlows,
  extractHistories,
  extractTaskList,
  isBusinessFlow,
  JD_DEFAULT_TRAFFIC_KEYWORDS,
  hostOf,
  findProxypinTool,
  formatFlowTitle,
  generateAutoJsHttpSnippet,
  parseMcpResult,
  summarizeTrafficWindow,
  type ProxyPinFlowDetail,
  type ProxypinFlow,
  type ProxypinHistory,
  type TrafficWindowSummary,
} from "@/lib/mcp/proxypin";
import type { McpSession } from "@/lib/mcp/session";
import { isRecord } from "@/lib/shared/guards";
import { copyTextToClipboard } from "@/lib/studio/clipboard";
import { formatJson } from "@/lib/shared/json";

export type ProxyPinPanelProps = {
  session: McpSession;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
  onUseInAi?: (prompt: string) => void;
  onInsertRequestBlock?: (block: { type: BlockType; params: Block["params"] }) => void;
};

type DetailMode = "detail" | "autojs" | "action" | "tasks";

function formatOutput(value: unknown): string {
  return typeof value === "string" ? value : formatJson(value);
}

function methodColor(method?: string): string {
  switch ((method ?? "").toUpperCase()) {
    case "GET":
      return STUDIO_COLORS.cyan;
    case "POST":
      return STUDIO_COLORS.accent;
    case "PUT":
    case "PATCH":
      return STUDIO_COLORS.warn;
    case "DELETE":
      return STUDIO_COLORS.danger;
    default:
      return STUDIO_COLORS.textSecondary;
  }
}

function statusBadgeTone(status?: string | number): StatusBadgeTone {
  const code = Number(status);
  if (!Number.isFinite(code)) return "neutral";
  if (code >= 500) return "error";
  if (code >= 400) return "warn";
  if (code >= 300) return "neutral";
  return "online";
}

export function ProxyPinPanel({
  session,
  onNotice,
  onUseInAi,
  onInsertRequestBlock,
}: ProxyPinPanelProps) {
  const [flows, setFlows] = useState<ProxypinFlow[]>([]);
  const [histories, setHistories] = useState<ProxypinHistory[]>([]);
  const [historyId, setHistoryId] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  // 默认只看接口：埋点、图片、静态资源在真机上能占一半以上，全列出来根本看不清业务请求。
  const [onlyApi, setOnlyApi] = useState(true);
  const [groupByHost, setGroupByHost] = useState(false);
  const [busy, setBusy] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [status, setStatus] = useState("");
  const [statusTone, setStatusTone] = useState<"success" | "warn" | "error">("warn");

  const [detail, setDetail] = useState<ProxypinFlow | null>(null);
  const [detailPayload, setDetailPayload] = useState<ProxyPinFlowDetail | null>(null);
  const [detailMode, setDetailMode] = useState<DetailMode>("detail");
  const [detailText, setDetailText] = useState("");
  const [actionText, setActionText] = useState("");
  const [detailBusy, setDetailBusy] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState("");
  const [windowStartIso, setWindowStartIso] = useState(() =>
    new Date(Date.now() - 5 * 60_000).toISOString(),
  );
  const [windowKeywords, setWindowKeywords] = useState("");
  const [windowSummary, setWindowSummary] = useState<TrafficWindowSummary | null>(null);

  const panelReqSeqRef = useRef(0);
  const detailReqSeqRef = useRef(0);

  // 换设备时由调用方用 key={session.endpoint} 重新挂载本面板，状态自然清空，
  // 不需要在 effect 里批量 setState（那会触发 react-hooks/set-state-in-effect）。
  useEffect(() => {
    return () => {
      panelReqSeqRef.current += 1;
      detailReqSeqRef.current += 1;
    };
  }, []);

  const closeDetail = () => {
    detailReqSeqRef.current += 1;
    setDetail(null);
    setDetailBusy(false);
  };

  const say = (message: string, tone: "success" | "warn" | "error" = "warn") => {
    setStatus(message);
    setStatusTone(tone);
    onNotice?.(message, tone);
  };

  const call = async (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    const tool = findProxypinTool(session.tools, name);
    if (!tool) throw new Error(`当前 Bridge 没有提供 ${name} 工具。`);
    const result = await session.client.callTool(tool, args, session.mode, session.protocolVersion);
    return parseMcpResult(result);
  };

  const proxyStatus = async () => {
    const seq = ++panelReqSeqRef.current;
    setBusy("status");
    setConfirmClear(false);
    try {
      const result = await call("get_proxy_status");
      if (panelReqSeqRef.current !== seq) return;
      say(`代理状态：${formatOutput(result).slice(0, 400)}`, "success");
    } catch (error) {
      if (panelReqSeqRef.current !== seq) return;
      say(error instanceof Error ? error.message : "读取代理状态失败。", "error");
    } finally {
      if (panelReqSeqRef.current === seq) setBusy("");
    }
  };

  const loadHistories = async () => {
    const seq = ++panelReqSeqRef.current;
    setBusy("histories");
    setConfirmClear(false);
    try {
      const result = await call("list_histories");
      if (panelReqSeqRef.current !== seq) return;
      const list = extractHistories(result);
      setHistories(list);
      say(
        list.length ? `已加载 ${list.length} 个历史会话。` : "暂无历史会话。",
        list.length ? "success" : "warn",
      );
    } catch (error) {
      if (panelReqSeqRef.current !== seq) return;
      say(error instanceof Error ? error.message : "读取历史会话失败。", "error");
    } finally {
      if (panelReqSeqRef.current === seq) setBusy("");
    }
  };

  const loadFlows = async (mode: "live" | "search" = "live") => {
    const seq = ++panelReqSeqRef.current;
    setBusy(mode);
    setConfirmClear(false);
    try {
      const args: Record<string, unknown> = {};
      if (historyId) args.history_id = historyId;
      if (query.trim()) {
        if (mode === "search" && findProxypinTool(session.tools, "search_flows")) {
          args.keyword = query.trim();
          const result = await call("search_flows", args);
          if (panelReqSeqRef.current !== seq) return;
          const list = extractFlows(result);
          setFlows(list);
          say(`正文搜索完成：${list.length} 条匹配。`, list.length ? "success" : "warn");
          return;
        }
        args.keyword = query.trim();
      } else {
        args.limit = 30;
      }
      const result = await call("list_flows", args);
      if (panelReqSeqRef.current !== seq) return;
      const list = extractFlows(result);
      setFlows(list);
      say(
        list.length
          ? `${mode === "search" ? "搜索" : "实时"}流量：${list.length} 条${historyId ? "（历史会话）" : ""}。`
          : "暂无匹配流量，请先在 ProxyPin 触发请求。",
        list.length ? "success" : "warn",
      );
    } catch (error) {
      if (panelReqSeqRef.current !== seq) return;
      say(error instanceof Error ? error.message : "读取流量失败。", "error");
    } finally {
      if (panelReqSeqRef.current === seq) setBusy("");
    }
  };

  const clearSession = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    const seq = ++panelReqSeqRef.current;
    setConfirmClear(false);
    setBusy("clear");
    try {
      await call("clear_session");
      if (panelReqSeqRef.current !== seq) return;
      setFlows([]);
      say("已清空 ProxyPin 实时捕获会话。", "success");
    } catch (error) {
      if (panelReqSeqRef.current !== seq) return;
      say(error instanceof Error ? error.message : "清空会话失败。", "error");
    } finally {
      if (panelReqSeqRef.current === seq) setBusy("");
    }
  };

  const openDetail = async (flow: ProxypinFlow) => {
    const seq = ++detailReqSeqRef.current;
    setDetail(flow);
    setDetailPayload(null);
    setDetailMode("detail");
    setDetailText("");
    setActionText("");
    setCopyFeedback("");
    setDetailBusy(true);
    try {
      const args: Record<string, unknown> = { id: flow.id };
      if (historyId) args.history_id = historyId;
      const result = await call("get_flow_detail", args);
      if (detailReqSeqRef.current !== seq) return;
      if (isRecord(result)) {
        setDetailPayload(result as ProxyPinFlowDetail);
      }
      setDetailText(formatOutput(result));
    } catch (error) {
      if (detailReqSeqRef.current !== seq) return;
      setDetailText(error instanceof Error ? error.message : "读取详情失败。");
    } finally {
      if (detailReqSeqRef.current === seq) setDetailBusy(false);
    }
  };

  const detailAction = async (name: string, extra: Record<string, unknown> = {}) => {
    if (!detail?.id) return;
    const seq = ++detailReqSeqRef.current;
    setDetailBusy(true);
    setCopyFeedback("");
    try {
      const args: Record<string, unknown> = { id: detail.id, ...extra };
      if (historyId) args.history_id = historyId;
      const result = await call(name, args);
      if (detailReqSeqRef.current !== seq) return;
      setActionText(formatOutput(result));
      setDetailMode("action");
      say(`${name} 已执行。`, "success");
    } catch (error) {
      if (detailReqSeqRef.current !== seq) return;
      setActionText(error instanceof Error ? error.message : `${name} 执行失败。`);
      setDetailMode("action");
      say(error instanceof Error ? error.message : `${name} 执行失败。`, "error");
    } finally {
      if (detailReqSeqRef.current === seq) setDetailBusy(false);
    }
  };

  // 任务接口（common_task_list / bff_rightsCenter_jdInteractTask 等）的响应里就是任务清单，
  // 直接列出来并能一键交给 AI 编成「点击任务 → 浏览 N 秒 → 领取奖励」的步骤骨架。
  const tasks = useMemo(() => extractTaskList(detailPayload), [detailPayload]);

  const handleTasksToAi = () => {
    if (!onUseInAi || tasks.length === 0) return;
    const lines = tasks.slice(0, 40).map((task, index) => {
      const parts = [`${index + 1}. ${task.name}`];
      if (task.desc) parts.push(`说明：${task.desc}`);
      if (task.waitSec) parts.push(`需停留 ${task.waitSec}s`);
      if (task.doText) parts.push(`按钮：${task.doText}`);
      if (task.done) parts.push("已完成");
      return parts.join("；");
    });
    onUseInAi(
      [
        "以下是抓包到的任务清单，请为其中的任务编排 AutoJs6 步骤：先点击任务，",
        "按「需停留」秒数浏览页面，再点击领取奖励；已完成的跳过。",
        "",
        ...lines,
      ].join("\n"),
    );
    closeDetail();
  };

  const visibleFlows = useMemo(
    () => (onlyApi ? flows.filter((flow) => isBusinessFlow(flow)) : flows),
    [flows, onlyApi],
  );

  const groupedFlows = useMemo(() => {
    if (!groupByHost) return [];
    const map = new Map<string, ProxypinFlow[]>();
    for (const flow of visibleFlows) {
      const host = flow.host?.trim() || hostOf(flow.url) || "其它";
      const bucket = map.get(host);
      if (bucket) bucket.push(flow);
      else map.set(host, [flow]);
    }
    return [...map.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([host, items]) => ({ host, flows: items }));
  }, [visibleFlows, groupByHost]);

  const autoJsSnippet = detail ? generateAutoJsHttpSnippet(detailPayload ?? detail) : "";

  const activeDisplayText =
    detailMode === "autojs" ? autoJsSnippet : detailMode === "action" ? actionText : detailText;

  const handleCopyCurrent = async () => {
    if (!activeDisplayText) return;
    const ok = await copyTextToClipboard(activeDisplayText);
    const label =
      detailMode === "autojs"
        ? "AutoJs6 http.request 代码"
        : detailMode === "action"
          ? "操作结果"
          : "抓包详情";
    const msg = ok ? `已复制${label}。` : "当前环境不支持自动复制，请长按文本手动复制。";
    setCopyFeedback(msg);
    onNotice?.(msg, ok ? "success" : "warn");
  };

  const handleSendToAi = () => {
    if (!onUseInAi || !detail) return;
    const snippet = autoJsSnippet;
    const title = formatFlowTitle(detail);
    const prompt = [
      `参考以下抓包接口（${title}），为当前项目编排或补充 AutoJs6 自动化流程（敏感凭证已脱敏）：`,
      "",
      snippet.slice(0, 900),
    ].join("\n");
    closeDetail();
    onUseInAi(prompt);
  };

  const handleInsertRequestStep = () => {
    if (!onInsertRequestBlock || !detail) return;
    const block = buildAutoJsHttpRequestBlock(detailPayload ?? detail);
    onInsertRequestBlock(block);
    closeDetail();
    say("已插入脱敏 http.request 脚本步骤（敏感凭证已脱敏，运行前请核对）。", "success");
  };

  const runTrafficWindowCheck = async (useJdPreset = false) => {
    const seq = ++panelReqSeqRef.current;
    setBusy("window");
    setConfirmClear(false);
    try {
      const kws = useJdPreset
        ? [...JD_DEFAULT_TRAFFIC_KEYWORDS]
        : windowKeywords
            .split(/[,，\s]+/)
            .map((k) => k.trim())
            .filter(Boolean);
      if (useJdPreset) {
        setWindowKeywords(JD_DEFAULT_TRAFFIC_KEYWORDS.join(", "));
      }
      const summary = await summarizeTrafficWindow(session, windowStartIso, kws, {
        historyId,
      });
      if (panelReqSeqRef.current !== seq) return;
      setWindowSummary(summary);
      const errCount = summary.errors.length;
      say(
        `时间窗抓包统计：新增 ${summary.totalFlows} 条（命中 ${summary.matchedFlows} 条，业务接口 ${summary.businessFlows} 条${errCount > 0 ? `，异常/风控 ${errCount} 条` : ""}）。`,
        errCount > 0 ? "warn" : summary.matchedFlows > 0 ? "success" : "warn",
      );
    } catch (error) {
      if (panelReqSeqRef.current !== seq) return;
      say(error instanceof Error ? error.message : "统计时间窗抓包失败。", "error");
    } finally {
      if (panelReqSeqRef.current === seq) setBusy("");
    }
  };

  const renderFlowRow = (flow: ProxypinFlow, keyPrefix: string) => (
    <Pressable
      key={`${keyPrefix}-${flow.id ?? flow.url}`}
      onPress={() => void openDetail(flow)}
      style={({ pressed }) => [s.flowRow, pressed && s.flowRowPressed]}
    >
      <View style={s.flowBody}>
        <View style={s.flowTop}>
          <AppText style={[s.method, { color: methodColor(flow.method) }]}>
            {(flow.method ?? "GET").toUpperCase()}
          </AppText>
          {flow.status === undefined ? null : flow.status === 0 ? (
            <StatusBadge tone="warn" label="无响应" />
          ) : (
            <StatusBadge tone={statusBadgeTone(flow.status)} label={String(flow.status)} />
          )}
        </View>
        <AppText style={s.flowUrl} numberOfLines={2}>
          {flow.url}
        </AppText>
        <AppText style={s.flowMeta} numberOfLines={1}>
          {[
            flow.id ? `#${flow.id}` : "",
            flow.mimeType,
            flow.durationMs ? `${flow.durationMs} ms` : "",
            flow.size ? `${flow.size} B` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </AppText>
      </View>
      <Feather name="chevron-right" size={16} color={STUDIO_COLORS.textMuted} />
    </Pressable>
  );

  return (
    <View style={s.stack}>
      <StudioCard
        eyebrow="PROXYPIN MCP"
        title="抓包工作台"
        subtitle={session.endpoint.replace(/^https?:\/\//, "")}
        right={<StatusBadge tone="online" dot label={`${flows.length} 条`} />}
      >
        <View style={s.actionRow}>
          <StudioButton
            variant="primary"
            size="sm"
            icon="activity"
            label="实时流量"
            loading={busy === "live"}
            disabled={Boolean(busy) && busy !== "live"}
            onPress={() => void loadFlows("live")}
          />
          <StudioButton
            variant="secondary"
            size="sm"
            icon="radio"
            label="代理状态"
            loading={busy === "status"}
            disabled={Boolean(busy) && busy !== "status"}
            onPress={() => void proxyStatus()}
          />
          <StudioButton
            variant="secondary"
            size="sm"
            icon="archive"
            label="历史会话"
            loading={busy === "histories"}
            disabled={Boolean(busy) && busy !== "histories"}
            onPress={() => void loadHistories()}
          />
          <StudioButton
            variant="secondary"
            size="sm"
            icon="bar-chart-2"
            label="窗口验收"
            loading={busy === "window"}
            disabled={Boolean(busy) && busy !== "window"}
            onPress={() => void runTrafficWindowCheck(false)}
          />
          <StudioButton
            variant="danger"
            size="sm"
            icon="trash-2"
            label={confirmClear ? "确认清空？" : "清空"}
            loading={busy === "clear"}
            disabled={Boolean(busy) && busy !== "clear"}
            onPress={() => void clearSession()}
          />
        </View>

        <View style={s.scopeNoticeBox}>
          <AppText style={s.scopeNoticeText}>
            支持任意 App 通用抓包与接口验收（关键词留空统计全量新增流量），也兼容京东任务词与 3004
            风控码识别。
          </AppText>
          <View style={s.windowFilterRow}>
            <AppTextInput
              value={windowKeywords}
              onChangeText={setWindowKeywords}
              placeholder="窗口验收关键词（逗号分隔，留空统计全量）"
              placeholderTextColor={STUDIO_COLORS.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={s.windowKeywordInput}
            />
            <Pressable
              onPress={() => setWindowStartIso(new Date().toISOString())}
              style={s.filterChip}
            >
              <AppText style={s.filterChipText}>从此刻起</AppText>
            </Pressable>
            <Pressable onPress={() => void runTrafficWindowCheck(true)} style={s.filterChip}>
              <AppText style={s.filterChipText}>仅看京东</AppText>
            </Pressable>
          </View>
        </View>

        {windowSummary ? (
          <View style={s.windowSummaryCard}>
            <AppText style={s.windowSummaryTitle}>
              新增 {windowSummary.totalFlows} 条 · 命中 {windowSummary.matchedFlows} 条 · 业务接口{" "}
              {windowSummary.businessFlows} 条 · 异常 {windowSummary.errors.length} 条
            </AppText>
            {windowSummary.hosts.length > 0 ? (
              <AppText style={s.windowSummaryMeta} numberOfLines={2}>
                域名：
                {windowSummary.hosts
                  .slice(0, 5)
                  .map((h) => `${h.host}(${h.count})`)
                  .join("、")}
              </AppText>
            ) : null}
            {windowSummary.endpoints.length > 0 ? (
              <AppText style={s.windowSummaryMeta} numberOfLines={2}>
                接口：
                {windowSummary.endpoints
                  .slice(0, 4)
                  .map((ep) => `${ep.method} ${ep.path}(${ep.count})`)
                  .join("；")}
              </AppText>
            ) : null}
            {windowSummary.errors.slice(0, 3).map((err, idx) => (
              <AppText
                key={`${err.flowId ?? err.url}-${idx}`}
                style={s.windowErrorText}
                numberOfLines={2}
              >
                异常 [{err.bizCode ?? err.httpStatus ?? err.kind}] {err.message} · {err.url}
              </AppText>
            ))}
          </View>
        ) : null}

        {histories.length > 0 ? (
          <Select
            label="流量来源"
            title="选择实时或历史会话"
            value={historyId ?? "__live__"}
            options={[
              { value: "__live__", label: "实时抓包" },
              ...histories.map((item) => ({ value: String(item.id), label: item.label })),
            ]}
            onChange={(id) => setHistoryId(id === "__live__" ? undefined : id)}
          />
        ) : null}

        <View style={s.searchRow}>
          <AppTextInput
            value={query}
            onChangeText={setQuery}
            placeholder="按 URL 关键字筛选或搜索响应正文…"
            placeholderTextColor={STUDIO_COLORS.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={s.searchInput}
          />
          <StudioButton
            variant="secondary"
            size="md"
            icon="search"
            label="搜索"
            loading={busy === "search"}
            disabled={Boolean(busy) && busy !== "search"}
            onPress={() => void loadFlows("search")}
          />
        </View>

        <View style={s.filterRow}>
          <Pressable
            onPress={() => setOnlyApi((v) => !v)}
            style={[s.filterChip, onlyApi && s.filterChipActive]}
          >
            <Feather
              name="filter"
              size={12}
              color={onlyApi ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
            />
            <AppText style={[s.filterChipText, onlyApi && s.filterChipTextActive]}>
              只看接口
            </AppText>
          </Pressable>
          <Pressable
            onPress={() => setGroupByHost((v) => !v)}
            style={[s.filterChip, groupByHost && s.filterChipActive]}
          >
            <Feather
              name="layers"
              size={12}
              color={groupByHost ? STUDIO_COLORS.accent : STUDIO_COLORS.textSecondary}
            />
            <AppText style={[s.filterChipText, groupByHost && s.filterChipTextActive]}>
              按域名分组
            </AppText>
          </Pressable>
          <AppText style={s.filterHint}>
            {visibleFlows.length}/{flows.length}
          </AppText>
        </View>

        {status ? (
          <AppText
            style={[
              s.statusText,
              {
                color:
                  statusTone === "success"
                    ? STUDIO_COLORS.accent
                    : statusTone === "error"
                      ? STUDIO_COLORS.danger
                      : STUDIO_COLORS.warn,
              },
            ]}
          >
            {status}
          </AppText>
        ) : null}

        {visibleFlows.length > 0 ? (
          <View style={s.flowList}>
            {groupByHost
              ? groupedFlows.map((group) => (
                  <View key={group.host}>
                    <View style={s.groupHeader}>
                      <AppText style={s.groupHeaderText} numberOfLines={1}>
                        {group.host}
                      </AppText>
                      <AppText style={s.groupHeaderCount}>{group.flows.length}</AppText>
                    </View>
                    {group.flows.map((flow) => renderFlowRow(flow, group.host))}
                  </View>
                ))
              : visibleFlows.map((flow) => renderFlowRow(flow, "live"))}
          </View>
        ) : (
          <View style={s.emptyBox}>
            <Feather name="wifi" size={16} color={STUDIO_COLORS.textMuted} />
            <AppText style={s.emptyText}>
              {flows.length > 0
                ? "当前过滤下没有接口请求，关掉「只看接口」看全部。"
                : "暂无抓包流量。先在 ProxyPin 中触发目标请求，再点「实时流量」。"}
            </AppText>
          </View>
        )}
      </StudioCard>

      <SheetModal
        visible={Boolean(detail)}
        onClose={closeDetail}
        eyebrow="FLOW DETAIL"
        title={detail ? formatFlowTitle(detail) : ""}
        maxWidth={680}
        footer={
          <View style={s.modalFooter}>
            {copyFeedback ? (
              <AppText style={s.copyFeedback} numberOfLines={1}>
                {copyFeedback}
              </AppText>
            ) : null}
            <View style={s.footerActions}>
              <StudioButton
                variant="secondary"
                size="sm"
                icon="copy"
                label="复制"
                disabled={!activeDisplayText || detailBusy}
                onPress={() => void handleCopyCurrent()}
              />
              {onInsertRequestBlock ? (
                <StudioButton
                  variant="primary"
                  size="sm"
                  icon="plus-square"
                  label="插入为脚本步骤"
                  disabled={!detail || detailBusy}
                  onPress={handleInsertRequestStep}
                />
              ) : null}
              {onUseInAi ? (
                <StudioButton
                  variant={onInsertRequestBlock ? "secondary" : "primary"}
                  size="sm"
                  icon="zap"
                  label="带入 AI"
                  disabled={!detail || detailBusy}
                  onPress={handleSendToAi}
                />
              ) : null}
            </View>
          </View>
        }
      >
        <View style={s.tabRow}>
          <Pressable
            onPress={() => setDetailMode("detail")}
            style={[s.modeTab, detailMode === "detail" && s.modeTabActive]}
          >
            <AppText style={[s.modeTabText, detailMode === "detail" && s.modeTabTextActive]}>
              详情
            </AppText>
          </Pressable>
          <Pressable
            onPress={() => setDetailMode("autojs")}
            style={[s.modeTab, detailMode === "autojs" && s.modeTabActive]}
          >
            <AppText style={[s.modeTabText, detailMode === "autojs" && s.modeTabTextActive]}>
              AutoJs6 代码
            </AppText>
          </Pressable>
          {tasks.length > 0 ? (
            <Pressable
              onPress={() => setDetailMode("tasks")}
              style={[s.modeTab, detailMode === "tasks" && s.modeTabActive]}
            >
              <AppText style={[s.modeTabText, detailMode === "tasks" && s.modeTabTextActive]}>
                任务清单（{tasks.length}）
              </AppText>
            </Pressable>
          ) : null}
          {actionText ? (
            <Pressable
              onPress={() => setDetailMode("action")}
              style={[s.modeTab, detailMode === "action" && s.modeTabActive]}
            >
              <AppText style={[s.modeTabText, detailMode === "action" && s.modeTabTextActive]}>
                输出
              </AppText>
            </Pressable>
          ) : null}
        </View>

        <View style={s.actionRow}>
          <StudioButton
            variant="ghost"
            size="sm"
            icon="repeat"
            label="重放"
            disabled={detailBusy}
            onPress={() => void detailAction("replay_flow")}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="terminal"
            label="cURL"
            disabled={detailBusy}
            onPress={() => void detailAction("export_flow_curl")}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="code"
            label="fetch"
            disabled={detailBusy}
            onPress={() => void detailAction("generate_code", { language: "fetch" })}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="code"
            label="Python"
            disabled={detailBusy}
            onPress={() => void detailAction("generate_code", { language: "python" })}
          />
        </View>

        <View style={s.codeBox}>
          <ScrollView style={s.detailScroll} nestedScrollEnabled>
            {detailBusy ? (
              <ActivityIndicator color={STUDIO_COLORS.accent} style={{ marginVertical: 16 }} />
            ) : detailMode === "tasks" ? (
              <View style={s.taskList}>
                {tasks.map((task, index) => (
                  <View key={`${task.name}-${index}`} style={s.taskRow}>
                    <AppText style={s.taskName} numberOfLines={2}>
                      {index + 1}. {task.name}
                      {task.done ? "（已完成）" : ""}
                    </AppText>
                    <AppText style={s.taskMeta} numberOfLines={2}>
                      {[task.desc, task.waitSec ? `停留 ${task.waitSec}s` : "", task.doText]
                        .filter(Boolean)
                        .join(" · ")}
                    </AppText>
                  </View>
                ))}
                {onUseInAi ? (
                  <StudioButton
                    variant="primary"
                    size="sm"
                    icon="zap"
                    label="交给 AI 编排步骤"
                    onPress={handleTasksToAi}
                  />
                ) : null}
              </View>
            ) : (
              <AppText selectable style={s.detailCode}>
                {activeDisplayText || "暂无可显示内容。"}
              </AppText>
            )}
          </ScrollView>
        </View>
      </SheetModal>
    </View>
  );
}

const s = StyleSheet.create({
  stack: {
    gap: SPACE.md,
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  searchInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.md,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  filterChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  filterChipActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  filterChipText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    fontWeight: "600",
  },
  filterChipTextActive: {
    color: STUDIO_COLORS.accent,
  },
  filterHint: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
    marginLeft: "auto",
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.xs,
    paddingTop: SPACE.md,
    paddingBottom: 4,
  },
  groupHeaderText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.cyan,
    fontWeight: "700",
    flexShrink: 1,
  },
  groupHeaderCount: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  taskList: {
    gap: SPACE.sm,
    paddingVertical: SPACE.sm,
  },
  taskRow: {
    gap: 2,
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: STUDIO_COLORS.border,
  },
  taskName: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  taskMeta: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  statusText: {
    ...TYPO.caption,
    lineHeight: 17,
  },
  flowList: {
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  flowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingVertical: SPACE.md,
    borderBottomWidth: 1,
    borderBottomColor: STUDIO_COLORS.border,
  },
  flowRowPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  flowBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  flowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  method: {
    ...TYPO.code,
    fontWeight: "800",
  },
  flowUrl: {
    ...TYPO.body,
    fontSize: 13,
    lineHeight: 18,
    color: STUDIO_COLORS.text,
  },
  flowMeta: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
  emptyBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    padding: SPACE.md,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  emptyText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    flex: 1,
    lineHeight: 17,
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.codeBg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    padding: 3,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    minHeight: 34,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACE.sm,
  },
  modeTabActive: {
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  modeTabText: {
    ...TYPO.buttonSm,
    color: STUDIO_COLORS.textSecondary,
  },
  modeTabTextActive: {
    color: STUDIO_COLORS.accent,
  },
  codeBox: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  detailScroll: {
    maxHeight: 360,
  },
  detailCode: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
  },
  modalFooter: {
    gap: SPACE.sm,
  },
  copyFeedback: {
    ...TYPO.caption,
    color: STUDIO_COLORS.accent,
  },
  footerActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: SPACE.sm,
  },
  scopeNoticeBox: {
    gap: SPACE.xs,
    padding: SPACE.sm,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  scopeNoticeText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    lineHeight: 16,
  },
  windowFilterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
    flexWrap: "wrap",
  },
  windowKeywordInput: {
    flex: 1,
    minWidth: 180,
    minHeight: 34,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.sm,
    color: STUDIO_COLORS.text,
    ...TYPO.caption,
  },
  windowSummaryCard: {
    gap: 4,
    padding: SPACE.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.codeBg,
  },
  windowSummaryTitle: {
    ...TYPO.caption,
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  windowSummaryMeta: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  windowErrorText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.warn,
  },
});
