import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from "react-native";
import { Text, TextInput } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import {
  AgentAbortError,
  runMcpAgent,
  type AgentEvent,
  type AgentToolCallLog,
} from "@/lib/autojs/mcp-agent";
import { AiServiceNotConfiguredError } from "@/lib/autojs/direct-rewrite";
import {
  getAiServiceCredentials,
  getAiServiceIndex,
  setDefaultAiService,
  subscribeAiServiceIndex,
  updateAiServiceModel,
  type AiServiceIndex,
  type AiServiceProfile,
} from "@/lib/autojs/ai-service-store";
import { FALLBACK_MODELS, fetchAvailableModels } from "@/lib/autojs/ai-models";
import type { McpSession } from "@/lib/mcp/session";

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

type UiEvent = AgentEvent | { type: "user"; content: string };

type Props = {
  session: McpSession | null;
  onOpenDevice: () => void;
  onOpenAiSettings: () => void;
};

const DEFAULT_PROMPT = "先调用 device_ping 和 device_info，告诉我设备型号、Android 版本和电量；不要修改任何设置。";

function shortJson(value: unknown, max = 900): string {
  try {
    const text = JSON.stringify(value, null, 2);
    return text.length > max ? `${text.slice(0, max)}\n…` : text;
  } catch {
    return String(value);
  }
}

function ToolEvent({ call }: { call: AgentToolCallLog }) {
  const tone =
    call.status === "ok" ? C.lime : call.status === "error" ? C.red : C.orange;
  return (
    <View style={[s.toolCard, { borderColor: tone + "55" }]}>
      <View style={s.rowBetween}>
        <Text style={[s.toolName, { color: tone }]}>
          工具 · {call.name || "(未命名)"}
        </Text>
        <Text style={[s.toolStatus, { color: tone }]}>
          {call.status === "running" ? "执行中…" : call.status === "ok" ? "完成" : "失败"}
        </Text>
      </View>
      <Text style={s.mono}>{shortJson(call.arguments ?? call.argumentsText, 700)}</Text>
      {call.resultText ? (
        <Text style={s.toolResult}>
          {call.resultText.length > 900
            ? `${call.resultText.slice(0, 900)}\n…`
            : call.resultText}
        </Text>
      ) : null}
      {call.error ? <Text style={s.toolError}>{call.error}</Text> : null}
    </View>
  );
}

export function AiAgentSection({
  session,
  onOpenDevice,
  onOpenAiSettings,
}: Props) {
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [events, setEvents] = useState<UiEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [autoExecute, setAutoExecute] = useState(true);
  const [profiles, setProfiles] = useState<AiServiceProfile[]>([]);
  const [profileId, setProfileId] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsFor, setModelsFor] = useState("");
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelNotice, setModelNotice] = useState("");
  const [profileLabel, setProfileLabel] = useState("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const lastDefaultRef = useRef<string | null | undefined>(undefined);
  const transcriptRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const profile = profiles.find((item) => item.id === profileId) ?? profiles[0];

  const applyIndex = useCallback((index: AiServiceIndex) => {
    const defaultChanged = index.defaultProfileId !== lastDefaultRef.current;
    lastDefaultRef.current = index.defaultProfileId;
    setProfiles(index.profiles);
    setProfileId((previous) =>
      !defaultChanged && index.profiles.some((item) => item.id === previous)
        ? previous
        : index.defaultProfileId ?? index.profiles[0]?.id ?? "",
    );
  }, []);

  // Load once, then stay in sync with AI settings (save / default / delete / model change).
  useEffect(() => {
    let mounted = true;
    getAiServiceIndex()
      .then((index) => {
        if (mounted) applyIndex(index);
      })
      .catch(() => {
        // Settings remain available through the AI settings screen.
      });
    const unsubscribe = subscribeAiServiceIndex((index) => {
      if (mounted) applyIndex(index);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [applyIndex]);

  const modelOptions = useMemo(() => {
    const fetched = modelsFor === profile?.id ? models : [];
    const current = profile?.model ?? "";
    const all = current ? [current, ...fetched.filter((item) => item !== current)] : fetched;
    return all.map((item) => ({ value: item, label: item, mono: true }));
  }, [models, modelsFor, profile?.id, profile?.model]);

  const loadModels = async (force = false) => {
    if (!profile) return;
    if (!force && modelsFor === profile.id && models.length) return;
    const target = profile;
    setLoadingModels(true);
    setModelNotice("");
    try {
      const credentials = await getAiServiceCredentials(target.id).catch(() => null);
      const result = await fetchAvailableModels({
        baseUrl: target.baseUrl,
        provider: target.provider,
        apiKey: credentials?.apiKey,
      });
      setModels(result.models);
      setModelsFor(target.id);
      setModelNotice(result.notice ?? `已读取 ${result.models.length} 个模型；也可直接输入模型名。`);
    } catch (caught) {
      setModels(FALLBACK_MODELS);
      setModelsFor(target.id);
      setModelNotice(`${caught instanceof Error ? caught.message : "无法读取模型列表。"} 已列出常用模型，也可直接输入。`);
    } finally {
      setLoadingModels(false);
    }
  };

  const chooseModel = async (next: string) => {
    if (!profile) return;
    const value = next.trim();
    if (!value || value === profile.model) return;
    const targetId = profile.id;
    setProfiles((previous) => previous.map((item) => (item.id === targetId ? { ...item, model: value } : item)));
    try {
      await updateAiServiceModel(targetId, value);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "模型保存失败。");
    }
  };

  const chooseProfile = (id: string) => {
    setProfileId(id);
    void setDefaultAiService(id).catch(() => {
      // Selection still applies to this screen.
    });
  };

  const appendEvent = (event: UiEvent) => {
    setEvents((previous) => {
      if (event.type === "tool") {
        const index = previous.findIndex(
          (item) => item.type === "tool" && item.call.id === event.call.id,
        );
        if (index >= 0) {
          const next = [...previous];
          next[index] = event;
          return next;
        }
      }
      return [...previous, event];
    });
  };

  const send = async () => {
    setError("");
    if (!session) {
      setError("尚未连接 MCP Bridge，正在等待自动连接；也可到设备页手动选择。");
      return;
    }
    if (!autoExecute) {
      setError("自动执行未开启。打开上方开关后才能让 AI 调用 MCP 工具。");
      return;
    }
    if (!prompt.trim()) {
      setError("请先描述任务。");
      return;
    }
    if (!profile) {
      setError("尚未配置 AI 服务。请打开 AI 设置添加服务。");
      onOpenAiSettings();
      return;
    }

    let credentials;
    try {
      credentials = await getAiServiceCredentials(profile.id);
    } catch (caught) {
      if (caught instanceof AiServiceNotConfiguredError) {
        setError(caught.message);
        onOpenAiSettings();
      } else {
        setError(caught instanceof Error ? caught.message : "无法读取 AI 服务配置。");
      }
      return;
    }
    if (!credentials) {
      setError("尚未配置 AI 服务。请打开 AI 设置添加服务。");
      onOpenAiSettings();
      return;
    }

    const activeModel = credentials.profile.model;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setProfileLabel(`${credentials.profile.name} · ${activeModel}`);
    appendEvent({ type: "user", content: prompt.trim() });

    try {
      await runMcpAgent({
        prompt,
        profile: { ...credentials.profile, model: activeModel },
        apiKey: credentials.apiKey,
        session,
        signal: controller.signal,
        onEvent: appendEvent,
      });
    } catch (caught) {
      if (caught instanceof AgentAbortError || (caught instanceof Error && caught.name === "AbortError")) {
        appendEvent({ type: "notice", message: "已停止 AI 工具执行。" });
      } else {
        const message = caught instanceof Error ? caught.message : "AI 执行失败。";
        setError(message);
        appendEvent({ type: "error", message });
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  return (
    <>
      <View style={s.sectionHead}>
        <View>
          <Text style={s.eyebrow}>AI DEVICE AGENT</Text>
          <Text style={s.sectionTitle}>AI 设备助手</Text>
        </View>
        <Text style={s.smallMuted}>
          {session ? `MCP · ${session.tools.length} 工具` : "MCP 未连接"}
        </Text>
      </View>

      {!session ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>正在等待 MCP Bridge</Text>
          <Text style={s.body}>
            打开 App 后会自动连接默认 Bridge。若自动连接失败，可到设备页选择预设或填写地址。
          </Text>
          <TouchableOpacity onPress={onOpenDevice} style={s.primary}>
            <Text style={s.primaryText}>去设备页连接 →</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={s.connectedCard}>
          <Text style={s.connectedTitle}>已连接 {session.endpoint}</Text>
          <Text style={s.smallMuted}>
            协议 {session.mode} · {session.protocolVersion} · {session.tools.length} 个工具
          </Text>
        </View>
      )}

      <View style={s.card}>
        <Text style={s.eyebrow}>MODEL</Text>
        {profiles.length ? (
          <View style={{ gap: 10 }}>
            <Select
              label="AI 服务"
              title="选择 AI 服务"
              value={profile?.id}
              options={profiles.map((item) => ({ value: item.id, label: item.name, description: item.baseUrl }))}
              disabled={running}
              onChange={chooseProfile}
            />
            <Select
              label="模型"
              title={`选择模型 · ${profile?.name ?? ""}`}
              value={profile?.model || undefined}
              options={modelOptions}
              allowCustom
              mono
              loading={loadingModels}
              notice={modelNotice}
              disabled={running || !profile}
              placeholder="点此选择或输入模型名"
              onOpen={() => void loadModels()}
              onChange={(value) => void chooseModel(value)}
            />
            <Text style={s.smallMuted}>选择后立即保存到该服务，AI 设置页同步更新。</Text>
          </View>
        ) : (
          <TouchableOpacity onPress={onOpenAiSettings} style={s.secondary}>
            <Text style={s.secondaryText}>添加 AI 服务</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.autoCard}>
        <View style={s.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={s.autoTitle}>自动执行 MCP 工具</Text>
            <Text style={s.autoText}>工具调用不再逐次确认，包括点击、输入、脚本和删除；可随时点“停止”。</Text>
          </View>
          <Switch
            value={autoExecute}
            onValueChange={setAutoExecute}
            trackColor={{ false: C.line, true: C.lime + "77" }}
            thumbColor={autoExecute ? C.lime : C.muted}
          />
        </View>
      </View>

      <View style={s.card}>
        <View style={s.rowBetween}>
          <View>
            <Text style={s.eyebrow}>TRANSCRIPT</Text>
            <Text style={s.cardTitle}>执行记录</Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              if (running) return;
              setEvents([]);
              setError("");
            }}
          >
            <Text style={[s.link, running && { opacity: 0.4 }]}>清空</Text>
          </TouchableOpacity>
        </View>
        <ScrollView
          ref={transcriptRef}
          style={s.transcript}
          contentContainerStyle={{ gap: 9 }}
          onContentSizeChange={() =>
            transcriptRef.current?.scrollToEnd({ animated: true })
          }
        >
          {events.length === 0 ? (
            <Text style={s.empty}>
              示例：先读取设备信息；打开设置并返回桌面；在当前屏幕找到“签到”并点击；运行一段 AutoJs6 脚本。
            </Text>
          ) : (
            events.map((event, index) => {
              if (event.type === "user") {
                return (
                  <View key={`user-${index}`} style={s.userCard}>
                    <Text style={s.userLabel}>你</Text>
                    <Text style={s.userText}>{event.content}</Text>
                  </View>
                );
              }
              if (event.type === "assistant") {
                return (
                  <View key={`assistant-${index}`} style={s.assistantCard}>
                    <Text style={s.assistantLabel}>AI</Text>
                    <Text style={s.assistantText}>{event.content}</Text>
                  </View>
                );
              }
              if (event.type === "tool") {
                return <ToolEvent key={`tool-${event.call.id}`} call={event.call} />;
              }
              if (event.type === "notice") {
                return (
                  <Text key={`notice-${index}`} style={s.notice}>
                    {event.message}
                  </Text>
                );
              }
              return (
                <Text key={`error-${index}`} style={s.errorText}>
                  {event.message}
                </Text>
              );
            })
          )}
        </ScrollView>
        {profileLabel ? <Text style={s.smallMuted}>模型：{profileLabel}</Text> : null}
      </View>

      <View style={s.card}>
        <Text style={s.eyebrow}>TASK</Text>
        <TextInput
          value={prompt}
          onChangeText={setPrompt}
          multiline
          editable={!running}
          placeholder="描述要让 AI 在手机上完成的任务…"
          placeholderTextColor="#65766E"
          style={s.input}
        />
        {error ? <Text style={s.errorText}>{error}</Text> : null}
        <View style={s.actions}>
          <TouchableOpacity onPress={onOpenAiSettings} style={s.secondary}>
            <Text style={s.secondaryText}>AI 设置</Text>
          </TouchableOpacity>
          {running ? (
            <TouchableOpacity onPress={stop} style={s.stopButton}>
              <Text style={s.stopText}>停止</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => void send()}
              disabled={!session || !autoExecute || !profile}
              style={[
                s.primary,
                (!session || !autoExecute || !profile) && { opacity: 0.45 },
              ]}
            >
              <Text style={s.primaryText}>执行任务 ↗</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  sectionHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 2, gap: 8 },
  eyebrow: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginBottom: 5 },
  sectionTitle: { color: C.text, fontSize: 18, fontWeight: "700" },
  smallMuted: { color: C.muted, fontSize: 10, lineHeight: 15, flexShrink: 1 },
  card: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 15, padding: 14, gap: 10 },
  cardTitle: { color: C.text, fontSize: 15, fontWeight: "700" },
  body: { color: C.muted, fontSize: 11, lineHeight: 18 },
  connectedCard: { backgroundColor: C.panel2, borderColor: C.lime + "55", borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  connectedTitle: { color: C.lime, fontSize: 11, fontWeight: "700", flexShrink: 1 },
  autoCard: { backgroundColor: C.panel2, borderColor: C.line, borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  autoTitle: { color: C.text, fontSize: 12, fontWeight: "800" },
  autoText: { color: C.muted, fontSize: 10, lineHeight: 16, marginTop: 4 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  modelRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  modelBox: { backgroundColor: C.bg, borderColor: C.line, borderWidth: 1, borderRadius: 10, padding: 9, gap: 7 },
  transcript: { maxHeight: 360 },
  empty: { color: C.muted, fontSize: 10, lineHeight: 17 },
  userCard: { backgroundColor: C.bg, borderRadius: 10, padding: 10, gap: 4 },
  userLabel: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  userText: { color: C.text, fontSize: 11, lineHeight: 17 },
  assistantCard: { backgroundColor: C.panel2, borderRadius: 10, padding: 10, gap: 4 },
  assistantLabel: { color: C.lime, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  assistantText: { color: C.text, fontSize: 11, lineHeight: 18 },
  toolCard: { backgroundColor: C.bg, borderWidth: 1, borderRadius: 10, padding: 9, gap: 5 },
  toolName: { fontSize: 10, fontWeight: "800", fontFamily: "monospace", flex: 1, flexShrink: 1 },
  toolStatus: { fontSize: 9, fontWeight: "700" },
  mono: { color: "#B9C8BE", fontFamily: "monospace", fontSize: 9, lineHeight: 14, flexWrap: "wrap" },
  toolResult: { color: C.muted, fontFamily: "monospace", fontSize: 9, lineHeight: 14 },
  toolError: { color: C.red, fontSize: 10, lineHeight: 15 },
  notice: { color: C.orange, fontSize: 10, lineHeight: 16 },
  errorText: { color: C.red, fontSize: 10, lineHeight: 16 },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 10, minHeight: 90, paddingHorizontal: 11, paddingVertical: 10, color: C.text, fontSize: 12, lineHeight: 18, textAlignVertical: "top" },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 9 },
  primary: { backgroundColor: C.lime, borderRadius: 9, paddingHorizontal: 13, paddingVertical: 10, alignSelf: "flex-start" },
  primaryText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  secondary: { borderWidth: 1, borderColor: C.line, borderRadius: 9, paddingHorizontal: 13, paddingVertical: 10, alignSelf: "flex-start" },
  secondaryText: { color: C.muted, fontSize: 10, fontWeight: "700" },
  stopButton: { backgroundColor: C.red, borderRadius: 9, paddingHorizontal: 15, paddingVertical: 10 },
  stopText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  link: { color: C.lime, fontSize: 10, fontWeight: "700" },
});
