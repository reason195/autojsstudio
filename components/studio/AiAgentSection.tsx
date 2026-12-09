import { Feather } from "@expo/vector-icons";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import {
  RADIUS,
  SPACE,
  STUDIO_COLORS,
  TYPO,
} from "@/constants/studio-theme";
import { FALLBACK_MODELS, fetchAvailableModels } from "@/lib/autojs/ai-models";
import {
  getAiServiceCredentials,
  getAiServiceIndex,
  setDefaultAiService,
  subscribeAiServiceIndex,
  updateAiServiceModel,
  type AiServiceIndex,
  type AiServiceProfile,
} from "@/lib/autojs/ai-service-store";
import { AiServiceNotConfiguredError } from "@/lib/autojs/direct-rewrite";
import {
  AgentAbortError,
  runMcpAgent,
  type AgentEvent,
  type AgentToolCallLog,
  type McpAgentMessage,
} from "@/lib/autojs/mcp-agent";
import type { McpSession } from "@/lib/mcp/session";

type UiEvent = AgentEvent | { type: "user"; content: string };

export type AiAgentSectionProps = {
  visible?: boolean;
  session: McpSession | null;
  onOpenDevice: () => void;
  onOpenAiSettings: () => void;
};

const QUICK_PROMPTS: readonly { label: string; prompt: string }[] = [
  {
    label: "查看当前窗口控件",
    prompt:
      "先调用 ui_current_window 和 ui_dump，列出当前页面关键可点击控件和文本，不要执行任何点击或输入操作。",
  },
  {
    label: "检查设备与无障碍",
    prompt:
      "先调用 device_ping 和 device_info，告诉我设备型号、Android 版本、电量和无障碍状态，不要修改任何设置。",
  },
  {
    label: "排查顶部报错",
    prompt:
      "只做只读检查：读取当前屏幕窗口状态和可用设备诊断信息，帮我排查可能出现的弹窗或报错原因。",
  },
];

const ROUND_PRESETS = [6, 10, 16] as const;

function shortJson(value: unknown, max = 900): string {
  try {
    const text = JSON.stringify(value, null, 2);
    return text.length > max ? `${text.slice(0, max)}\n…` : text;
  } catch {
    return String(value);
  }
}

function ToolEventCard({ call }: { call: AgentToolCallLog }) {
  const tone =
    call.status === "ok"
      ? STUDIO_COLORS.accent
      : call.status === "error"
        ? STUDIO_COLORS.danger
        : STUDIO_COLORS.warn;
  const border =
    call.status === "ok"
      ? STUDIO_COLORS.borderAccent
      : call.status === "error"
        ? STUDIO_COLORS.dangerBorder
        : STUDIO_COLORS.warnBorder;
  const iconName =
    call.status === "ok"
      ? "check-circle"
      : call.status === "error"
        ? "alert-circle"
        : "loader";

  return (
    <View style={[s.toolCard, { borderColor: border }]}>
      <View style={s.rowBetween}>
        <View style={s.toolTitleRow}>
          <Feather name={iconName} size={14} color={tone} />
          <AppText style={[s.toolName, { color: tone }]} numberOfLines={1}>
            {call.name || "(未命名工具)"}
          </AppText>
        </View>
        <StatusBadge
          label={
            call.status === "running"
              ? "执行中"
              : call.status === "ok"
                ? "完成"
                : "失败"
          }
          tone={
            call.status === "ok"
              ? "online"
              : call.status === "error"
                ? "error"
                : "warn"
          }
        />
      </View>
      <AppText style={s.codeBlock}>
        {shortJson(call.arguments ?? call.argumentsText, 700)}
      </AppText>
      {call.resultText ? (
        <AppText style={s.toolResult}>
          {call.resultText.length > 900
            ? `${call.resultText.slice(0, 900)}\n…`
            : call.resultText}
        </AppText>
      ) : null}
      {call.error ? <AppText style={s.errorText}>{call.error}</AppText> : null}
    </View>
  );
}

export function AiAgentSection({
  visible = true,
  session,
  onOpenDevice,
  onOpenAiSettings,
}: AiAgentSectionProps) {
  const [prompt, setPrompt] = useState(QUICK_PROMPTS[1].prompt);
  const [events, setEvents] = useState<UiEvent[]>([]);
  const [history, setHistory] = useState<McpAgentMessage[]>([]);
  const [running, setRunning] = useState(false);
  const [autoExecute, setAutoExecute] = useState(true);
  const [maxRounds, setMaxRounds] = useState<number>(10);
  const [configExpanded, setConfigExpanded] = useState(false);
  const [profiles, setProfiles] = useState<AiServiceProfile[]>([]);
  const [profileId, setProfileId] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsFor, setModelsFor] = useState("");
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelNotice, setModelNotice] = useState("");
  const [error, setError] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const lastDefaultRef = useRef<string | null | undefined>(undefined);
  const transcriptRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const profile = profiles.find((item) => item.id === profileId) ?? profiles[0];
  const turnCount = useMemo(
    () => history.filter((item) => item.role === "user").length,
    [history],
  );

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

  // Load AI services and ensure any active agent run is aborted on unmount.
  useEffect(() => {
    mountedRef.current = true;
    getAiServiceIndex()
      .then((index) => {
        if (mountedRef.current) applyIndex(index);
      })
      .catch(() => {
        // Settings remain accessible through the AI settings modal.
      });
    const unsubscribe = subscribeAiServiceIndex((index) => {
      if (mountedRef.current) applyIndex(index);
    });
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
      unsubscribe();
    };
  }, [applyIndex]);

  const modelOptions = useMemo(() => {
    const fetched = modelsFor === profile?.id ? models : [];
    const current = profile?.model ?? "";
    const all = current
      ? [current, ...fetched.filter((item) => item !== current)]
      : fetched;
    return all.map((item) => ({ value: item, label: item, mono: true }));
  }, [models, modelsFor, profile?.id, profile?.model]);

  const loadModels = async (force = false) => {
    if (!profile) return;
    if (!force && modelsFor === profile.id && models.length) return;
    const target = profile;
    setLoadingModels(true);
    setModelNotice("");
    try {
      const credentials = await getAiServiceCredentials(target.id).catch(
        () => null,
      );
      const result = await fetchAvailableModels({
        baseUrl: target.baseUrl,
        provider: target.provider,
        apiKey: credentials?.apiKey,
      });
      if (!mountedRef.current) return;
      setModels(result.models);
      setModelsFor(target.id);
      setModelNotice(
        result.notice ?? `已读取 ${result.models.length} 个模型；也可直接输入模型名。`,
      );
    } catch (caught) {
      if (!mountedRef.current) return;
      setModels(FALLBACK_MODELS);
      setModelsFor(target.id);
      setModelNotice(
        `${caught instanceof Error ? caught.message : "无法读取模型列表。"} 已列出常用模型，也可直接输入。`,
      );
    } finally {
      if (mountedRef.current) setLoadingModels(false);
    }
  };

  const chooseModel = async (next: string) => {
    if (!profile) return;
    const value = next.trim();
    if (!value || value === profile.model) return;
    const targetId = profile.id;
    setProfiles((previous) =>
      previous.map((item) =>
        item.id === targetId ? { ...item, model: value } : item,
      ),
    );
    try {
      await updateAiServiceModel(targetId, value);
    } catch (caught) {
      if (mountedRef.current) {
        setError(caught instanceof Error ? caught.message : "模型保存失败。");
      }
    }
  };

  const chooseProfile = (id: string) => {
    setProfileId(id);
    void setDefaultAiService(id).catch(() => {
      // Selection still applies locally.
    });
  };

  const appendEvent = useCallback((event: UiEvent) => {
    if (!mountedRef.current) return;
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
  }, []);

  const clearConversation = () => {
    if (running) return;
    setEvents([]);
    setHistory([]);
    setError("");
  };

  const send = async () => {
    if (running) return;
    setError("");
    if (!session) {
      setError("尚未连接 MCP Bridge，可前往设备页选择预设或手动连接。");
      return;
    }
    if (!autoExecute) {
      setError("自动执行未开启。请展开顶部配置条开启自动执行开关。");
      return;
    }
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      setError("请先描述要在设备上执行的任务。");
      return;
    }
    if (!profile) {
      setError("尚未配置 AI 服务。请先添加服务配置。");
      onOpenAiSettings();
      return;
    }

    let credentials;
    try {
      credentials = await getAiServiceCredentials(profile.id);
    } catch (caught) {
      if (!mountedRef.current) return;
      if (caught instanceof AiServiceNotConfiguredError) {
        setError(caught.message);
        onOpenAiSettings();
      } else {
        setError(
          caught instanceof Error ? caught.message : "无法读取 AI 服务配置。",
        );
      }
      return;
    }
    if (!mountedRef.current) return;
    if (!credentials) {
      setError("尚未配置 AI 服务。请先打开 AI 设置添加服务。");
      onOpenAiSettings();
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    appendEvent({ type: "user", content: trimmedPrompt });

    try {
      const result = await runMcpAgent({
        prompt: trimmedPrompt,
        profile: credentials.profile,
        apiKey: credentials.apiKey,
        session,
        signal: controller.signal,
        history,
        maxRounds,
        onEvent: appendEvent,
      });
      if (mountedRef.current) {
        setHistory(result.messages);
        setPrompt("");
      }
    } catch (caught) {
      if (!mountedRef.current) return;
      if (
        caught instanceof AgentAbortError ||
        (caught instanceof Error && caught.name === "AbortError")
      ) {
        appendEvent({ type: "notice", message: "已停止 AI 工具执行。" });
      } else {
        const message =
          caught instanceof Error ? caught.message : "AI 执行失败。";
        setError(message);
        appendEvent({ type: "error", message });
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (mountedRef.current) {
        setRunning(false);
      }
    }
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  if (!visible) return null;

  return (
    <View style={s.root}>
      <View style={s.pageHeader}>
        <View style={s.pageHeaderText}>
          <AppText style={s.eyebrow}>AI DEVICE AGENT</AppText>
          <AppText style={s.pageTitle}>AI 设备助手</AppText>
        </View>
        <StatusBadge
          label={session ? `MCP · ${session.tools.length} 工具` : "MCP 未连接"}
          tone={session ? "online" : "offline"}
          dot
          onPress={onOpenDevice}
        />
      </View>

      {!session ? (
        <StudioCard
          tone="warn"
          title="等待 MCP Bridge 连接"
          subtitle="连接后 AI 可直接调用设备信息、控件树与脚本工具"
          right={
            <StudioButton
              label="去连接"
              variant="primary"
              size="sm"
              icon="smartphone"
              onPress={onOpenDevice}
            />
          }
        >
          <AppText style={s.captionText}>
            打开应用会自动尝试默认预设；如未连上请到设备页选择或输入地址。
          </AppText>
        </StudioCard>
      ) : null}

      {/* Compact collapsible configuration bar */}
      <StudioCard padded={false}>
        <Pressable
          onPress={() => setConfigExpanded((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={configExpanded ? "收起助手配置" : "展开助手配置"}
          style={({ pressed }) => [
            s.configSummaryRow,
            pressed && s.configSummaryPressed,
          ]}
        >
          <View style={s.configSummaryLeft}>
            <Feather name="cpu" size={15} color={STUDIO_COLORS.accent} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText style={s.configTitle} numberOfLines={1}>
                {profile
                  ? `${profile.name} · ${profile.model}`
                  : "未配置 AI 服务（点击设置）"}
              </AppText>
              <AppText style={s.configSub} numberOfLines={1}>
                {session
                  ? `${session.endpoint.replace(/^https?:\/\//, "")} · 最多 ${maxRounds} 轮`
                  : `最多 ${maxRounds} 轮 · 等待 Bridge`}
              </AppText>
            </View>
          </View>
          <View style={s.configSummaryRight}>
            <StatusBadge
              label={autoExecute ? "自动执行" : "已暂停"}
              tone={autoExecute ? "accent" : "warn"}
            />
            <Feather
              name={configExpanded ? "chevron-up" : "chevron-down"}
              size={18}
              color={STUDIO_COLORS.textSecondary}
            />
          </View>
        </Pressable>

        {configExpanded ? (
          <View style={s.configBody}>
            {profiles.length ? (
              <>
                <Select
                  label="AI 服务"
                  title="选择 AI 服务"
                  value={profile?.id}
                  options={profiles.map((item) => ({
                    value: item.id,
                    label: item.name,
                    description: item.baseUrl,
                  }))}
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
              </>
            ) : (
              <StudioButton
                label="添加 AI 服务配置"
                variant="primary"
                size="sm"
                icon="plus"
                onPress={onOpenAiSettings}
              />
            )}

            <View style={s.rowBetween}>
              <View style={{ flex: 1 }}>
                <AppText style={s.label}>单次最大步数</AppText>
                <AppText style={s.captionText}>限制工具循环轮数，防止过度调用</AppText>
              </View>
              <View style={s.roundGroup}>
                {ROUND_PRESETS.map((step) => {
                  const active = maxRounds === step;
                  return (
                    <Pressable
                      key={step}
                      disabled={running}
                      onPress={() => setMaxRounds(step)}
                      style={[s.roundChip, active && s.roundChipActive]}
                    >
                      <AppText
                        style={[
                          s.roundChipText,
                          active && s.roundChipTextActive,
                        ]}
                      >
                        {step}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={s.switchRow}>
              <View style={{ flex: 1 }}>
                <AppText style={s.label}>自动执行 MCP 工具</AppText>
                <AppText style={s.captionText}>
                  允许 AI 直接调用设备工具，可随时点击「停止」中断
                </AppText>
              </View>
              <Switch
                value={autoExecute}
                onValueChange={setAutoExecute}
                trackColor={{
                  false: STUDIO_COLORS.surfaceHover,
                  true: STUDIO_COLORS.borderAccent,
                }}
                thumbColor={
                  autoExecute ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted
                }
              />
            </View>

            <View style={s.configFooter}>
              <StudioButton
                label="管理 AI 服务"
                variant="ghost"
                size="sm"
                icon="settings"
                onPress={onOpenAiSettings}
              />
            </View>
          </View>
        ) : null}
      </StudioCard>

      {/* Main terminal-like conversation & tool stream */}
      <StudioCard
        eyebrow="TRANSCRIPT"
        title="执行对话流"
        right={
          <View style={s.transcriptActions}>
            <StatusBadge
              label={turnCount > 0 ? `第 ${turnCount} 轮` : "新会话"}
              tone={turnCount > 0 ? "accent" : "neutral"}
            />
            <StudioButton
              label="清空对话"
              variant="ghost"
              size="sm"
              icon="trash-2"
              disabled={running || (events.length === 0 && history.length === 0)}
              onPress={clearConversation}
            />
          </View>
        }
      >
        <ScrollView
          ref={transcriptRef}
          nestedScrollEnabled
          style={s.transcript}
          contentContainerStyle={s.transcriptContent}
          onContentSizeChange={() =>
            transcriptRef.current?.scrollToEnd({ animated: true })
          }
        >
          {events.length === 0 ? (
            <View style={s.emptyBox}>
              <Feather
                name="terminal"
                size={20}
                color={STUDIO_COLORS.textMuted}
              />
              <AppText style={s.emptyTitle}>等待指令</AppText>
              <AppText style={s.emptyDesc}>
                支持多轮连续追问；可点下方快捷芯片快速只读探查当前设备状态与界面控件。
              </AppText>
            </View>
          ) : (
            events.map((event, index) => {
              if (event.type === "user") {
                return (
                  <View key={`user-${index}`} style={s.userBubble}>
                    <AppText style={s.userLabel}>YOU</AppText>
                    <AppText style={s.messageText}>{event.content}</AppText>
                  </View>
                );
              }
              if (event.type === "assistant") {
                return (
                  <View key={`assistant-${index}`} style={s.assistantBubble}>
                    <AppText style={s.assistantLabel}>ASSISTANT</AppText>
                    <AppText style={s.messageText}>{event.content}</AppText>
                  </View>
                );
              }
              if (event.type === "tool") {
                return (
                  <ToolEventCard
                    key={`tool-${event.call.id}`}
                    call={event.call}
                  />
                );
              }
              if (event.type === "notice") {
                return (
                  <View key={`notice-${index}`} style={s.noticeRow}>
                    <Feather
                      name="info"
                      size={14}
                      color={STUDIO_COLORS.warn}
                    />
                    <AppText style={s.noticeText}>{event.message}</AppText>
                  </View>
                );
              }
              return (
                <View key={`error-${index}`} style={s.noticeRow}>
                  <Feather
                    name="alert-triangle"
                    size={14}
                    color={STUDIO_COLORS.danger}
                  />
                  <AppText style={s.errorText}>{event.message}</AppText>
                </View>
              );
            })
          )}
        </ScrollView>
      </StudioCard>

      {/* Prompt composer with 3 read-only quick chips */}
      <StudioCard eyebrow="COMMAND" title="发送任务">
        <View style={s.chipRow}>
          {QUICK_PROMPTS.map((chip) => (
            <Pressable
              key={chip.label}
              disabled={running}
              onPress={() => setPrompt(chip.prompt)}
              style={({ pressed }) => [
                s.quickChip,
                pressed && s.quickChipPressed,
                running && s.disabled,
              ]}
            >
              <Feather
                name="zap"
                size={12}
                color={STUDIO_COLORS.cyan}
              />
              <AppText style={s.quickChipText}>{chip.label}</AppText>
            </Pressable>
          ))}
        </View>

        <AppTextInput
          value={prompt}
          onChangeText={setPrompt}
          multiline
          editable={!running}
          placeholder={
            turnCount > 0
              ? "继续追问或下达下一步设备操作…"
              : "描述要让 AI 在设备上执行的任务…"
          }
          placeholderTextColor={STUDIO_COLORS.textMuted}
          style={s.input}
        />

        {error ? <AppText style={s.errorText}>{error}</AppText> : null}

        <View style={s.composerActions}>
          <StudioButton
            label="AI 设置"
            variant="ghost"
            size="sm"
            icon="settings"
            onPress={onOpenAiSettings}
          />
          {running ? (
            <StudioButton
              label="停止执行"
              variant="danger"
              size="md"
              icon="square"
              onPress={stop}
            />
          ) : (
            <StudioButton
              label={turnCount > 0 ? "继续发送" : "执行任务"}
              variant="primary"
              size="md"
              icon="send"
              disabled={!session || !autoExecute || !profile || !prompt.trim()}
              onPress={() => void send()}
            />
          )}
        </View>
      </StudioCard>
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    gap: SPACE.md,
  },
  pageHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: SPACE.md,
  },
  pageHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    ...TYPO.eyebrow,
    color: STUDIO_COLORS.cyan,
  },
  pageTitle: {
    ...TYPO.pageTitle,
    color: STUDIO_COLORS.text,
  },
  configSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  configSummaryPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  configSummaryLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  configSummaryRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexShrink: 0,
  },
  configTitle: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
  },
  configSub: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    marginTop: 2,
  },
  configBody: {
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
    padding: SPACE.lg,
    gap: SPACE.md,
  },
  configFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
    paddingTop: SPACE.xs,
  },
  label: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  captionText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  roundGroup: {
    flexDirection: "row",
    gap: 6,
  },
  roundChip: {
    minWidth: 38,
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
  },
  roundChipActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  roundChipText: {
    ...TYPO.buttonSm,
    color: STUDIO_COLORS.textSecondary,
  },
  roundChipTextActive: {
    color: STUDIO_COLORS.accent,
  },
  transcriptActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  transcript: {
    maxHeight: 380,
  },
  transcriptContent: {
    gap: SPACE.sm,
  },
  emptyBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SPACE.xl,
    paddingHorizontal: SPACE.md,
    gap: 6,
    backgroundColor: STUDIO_COLORS.codeBg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  emptyTitle: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
  },
  emptyDesc: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    textAlign: "center",
  },
  userBubble: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: 4,
  },
  userLabel: {
    ...TYPO.eyebrow,
    color: STUDIO_COLORS.cyan,
  },
  assistantBubble: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: 4,
  },
  assistantLabel: {
    ...TYPO.eyebrow,
    color: STUDIO_COLORS.accent,
  },
  messageText: {
    ...TYPO.body,
    color: STUDIO_COLORS.text,
  },
  toolCard: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  toolTitleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  toolName: {
    ...TYPO.code,
    fontWeight: "700",
    flexShrink: 1,
  },
  codeBlock: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
  },
  toolResult: {
    ...TYPO.code,
    color: STUDIO_COLORS.textSecondary,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
    paddingTop: SPACE.sm,
  },
  noticeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  noticeText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.warn,
    flex: 1,
  },
  errorText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.danger,
    flex: 1,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  quickChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.cyanBorder,
    backgroundColor: STUDIO_COLORS.cyanSoft,
  },
  quickChipPressed: {
    opacity: 0.78,
  },
  quickChipText: {
    ...TYPO.caption,
    fontWeight: "700",
    color: STUDIO_COLORS.cyan,
  },
  input: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    minHeight: 96,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.md,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
    textAlignVertical: "top",
  },
  composerActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  disabled: {
    opacity: 0.45,
  },
});
