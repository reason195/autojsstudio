import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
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
import { AgentAbortError, runMcpAgent, type McpAgentMessage } from "@/lib/autojs/mcp-agent";
import type { McpSession } from "@/lib/mcp/session";

import { AgentComposer, QUICK_PROMPTS } from "./AiAgentComposer";
import { AgentConfig } from "./AiAgentConfig";
import { AgentTranscript, type UiEvent } from "./AiAgentTranscript";

export type AiAgentSectionProps = {
  visible?: boolean;
  session: McpSession | null;
  proxypinSession?: McpSession | null;
  onOpenDevice: () => void;
  onOpenAiSettings: () => void;
};

export function AiAgentSection({
  visible = true,
  session,
  proxypinSession = null,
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

  const profile = profiles.find((item) => item.id === profileId) ?? profiles[0];
  const turnCount = useMemo(() => history.filter((item) => item.role === "user").length, [history]);
  const extraSessions = useMemo(
    () =>
      proxypinSession && proxypinSession.endpoint !== session?.endpoint
        ? [{ label: "ProxyPin", prefix: "proxypin_", session: proxypinSession }]
        : [],
    [proxypinSession, session?.endpoint],
  );
  const hasAnySession = Boolean(session || proxypinSession);

  const applyIndex = useCallback((index: AiServiceIndex) => {
    const defaultChanged = index.defaultProfileId !== lastDefaultRef.current;
    lastDefaultRef.current = index.defaultProfileId;
    setProfiles(index.profiles);
    setProfileId((previous) =>
      !defaultChanged && index.profiles.some((item) => item.id === previous)
        ? previous
        : (index.defaultProfileId ?? index.profiles[0]?.id ?? ""),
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
      previous.map((item) => (item.id === targetId ? { ...item, model: value } : item)),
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
    if (!hasAnySession) {
      setError("尚未连接 AutoJs6 或 ProxyPin MCP，请前往「连接手机」页连接。");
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
        setError(caught instanceof Error ? caught.message : "无法读取 AI 服务配置。");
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
        extraSessions,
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
        const message = caught instanceof Error ? caught.message : "AI 执行失败。";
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
        <View style={s.badgeGroup}>
          <StatusBadge
            label={session ? `AutoJs6 · ${session.tools.length}` : "AutoJs6 未连"}
            tone={session ? "online" : "offline"}
            dot={Boolean(session)}
            onPress={onOpenDevice}
          />
          {proxypinSession ? (
            <StatusBadge
              label={`ProxyPin · ${proxypinSession.tools.length}`}
              tone="online"
              dot
              onPress={onOpenDevice}
            />
          ) : null}
        </View>
      </View>

      {!hasAnySession ? (
        <StudioCard
          tone="warn"
          title="等待 MCP 连接"
          subtitle="连接 AutoJs6 或 ProxyPin 后，AI 可直接调用设备控件树、脚本与抓包工具"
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
            可在「连接手机」页同时连接 AutoJs6 与 ProxyPin MCP，AI 会自动合并两者的工具。
          </AppText>
        </StudioCard>
      ) : null}

      <AgentConfig
        expanded={configExpanded}
        profiles={profiles}
        profile={profile}
        session={session ?? proxypinSession}
        modelOptions={modelOptions}
        loadingModels={loadingModels}
        modelNotice={modelNotice}
        running={running}
        autoExecute={autoExecute}
        maxRounds={maxRounds}
        onToggle={() => setConfigExpanded((previous) => !previous)}
        onChooseProfile={chooseProfile}
        onChooseModel={(value) => void chooseModel(value)}
        onLoadModels={() => void loadModels()}
        onChangeMaxRounds={setMaxRounds}
        onChangeAutoExecute={setAutoExecute}
        onOpenAiSettings={onOpenAiSettings}
      />

      <AgentTranscript
        events={events}
        turnCount={turnCount}
        running={running}
        canClear={events.length > 0 || history.length > 0}
        onClear={clearConversation}
      />

      <AgentComposer
        prompt={prompt}
        turnCount={turnCount}
        running={running}
        error={error}
        canSend={Boolean(hasAnySession && autoExecute && profile && prompt.trim())}
        onChangePrompt={setPrompt}
        onOpenAiSettings={onOpenAiSettings}
        onSend={() => void send()}
        onStop={stop}
      />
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
  badgeGroup: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 6,
  },
  eyebrow: {
    ...TYPO.eyebrow,
    color: STUDIO_COLORS.cyan,
  },
  pageTitle: {
    ...TYPO.pageTitle,
    color: STUDIO_COLORS.text,
  },
  captionText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
});
