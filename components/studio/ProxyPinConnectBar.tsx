import { Feather } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { getTestProviders } from "@/lib/dev/test-providers";
import {
  connectMcpSession,
  DEFAULT_PROXYPIN_ENDPOINT,
  loadProxypinEndpoint,
  saveProxypinEndpoint,
} from "@/lib/mcp/connect";
import { isProxypinSession } from "@/lib/mcp/proxypin";
import type { McpSession } from "@/lib/mcp/session";

export type ProxyPinConnectBarProps = {
  /** Dedicated ProxyPin MCP session managed independently from AutoJs6 Bridge. */
  proxypinSession: McpSession | null;
  /** Optional fallback if user connected a ProxyPin server in the main Bridge tab. */
  sharedBridgeSession: McpSession | null;
  onProxypinSessionChanged: (session: McpSession | null) => void;
  onNotice?: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
};

export function ProxyPinConnectBar({
  proxypinSession,
  sharedBridgeSession,
  onProxypinSessionChanged,
  onNotice,
}: ProxyPinConnectBarProps) {
  const presets = useMemo(() => {
    const providers = getTestProviders()?.mcp ?? [];
    const proxypinPresets = providers.filter(
      (item) => /:9127(?:\/|$)/.test(item.endpoint) || /proxypin/i.test(item.name),
    );
    return proxypinPresets;
  }, []);

  const [endpoint, setEndpoint] = useState(presets[0]?.endpoint ?? DEFAULT_PROXYPIN_ENDPOINT);
  const [token, setToken] = useState(presets[0]?.token ?? "");
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    void loadProxypinEndpoint().then((saved) => {
      if (mountedRef.current && saved) {
        setEndpoint(saved);
      }
    });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const sharedIsProxypin = Boolean(
    !proxypinSession &&
    sharedBridgeSession &&
    isProxypinSession(sharedBridgeSession.endpoint, sharedBridgeSession.tools),
  );
  const effectiveSession = proxypinSession ?? (sharedIsProxypin ? sharedBridgeSession : null);

  const handleConnect = async (targetUrl = endpoint, targetToken = token) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setErrorText("请填写 ProxyPin MCP 地址（例如 http://127.0.0.1:9127/mcp）。");
      return;
    }
    setBusy(true);
    setErrorText("");
    try {
      const nextSession = await connectMcpSession({
        endpoint: trimmed,
        bearerToken: targetToken,
      });
      if (!mountedRef.current) return;

      onProxypinSessionChanged(nextSession);
      void saveProxypinEndpoint(nextSession.endpoint);

      const looksLikeProxypin = isProxypinSession(nextSession.endpoint, nextSession.tools);
      const msg = looksLikeProxypin
        ? `ProxyPin MCP 已独立连接（${nextSession.tools.length} 个工具）`
        : `已连接 ${nextSession.endpoint}（未检测到标准 ProxyPin 工具，仍可尝试调用）`;
      onNotice?.(msg, looksLikeProxypin ? "success" : "warn");
    } catch (error) {
      if (!mountedRef.current) return;
      const msg = error instanceof Error ? error.message : "连接 ProxyPin MCP 失败。";
      setErrorText(msg);
      onNotice?.(`ProxyPin 连接失败：${msg}`, "error");
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleDisconnect = () => {
    onProxypinSessionChanged(null);
    setErrorText("");
    onNotice?.("已断开 ProxyPin 独立连接（AutoJs6 连接不受影响）。", "info");
  };

  return (
    <View style={s.card}>
      <View style={s.headerRow}>
        <View style={s.titleWrap}>
          <AppText style={s.title}>ProxyPin MCP 独立连接</AppText>
          <AppText style={s.subtitle}>
            与 AutoJs6 连接并行在线，互不顶掉；抓包后可直接送给 AI 写脚本
          </AppText>
        </View>
        <StatusBadge
          tone={effectiveSession ? "online" : "neutral"}
          dot={Boolean(effectiveSession)}
          label={
            proxypinSession
              ? `独立在线 · ${proxypinSession.tools.length} 工具`
              : sharedIsProxypin
                ? "复用主连接"
                : "未连接"
          }
        />
      </View>

      <View style={s.inputRow}>
        <AppTextInput
          value={endpoint}
          onChangeText={(val) => {
            setEndpoint(val);
            if (errorText) setErrorText("");
          }}
          placeholder={DEFAULT_PROXYPIN_ENDPOINT}
          placeholderTextColor={STUDIO_COLORS.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={s.input}
        />
        <StudioButton
          label={busy ? "连接中" : proxypinSession ? "重连" : "连接"}
          variant="primary"
          size="sm"
          icon="link"
          disabled={busy}
          onPress={() => void handleConnect()}
        />
        {proxypinSession ? (
          <StudioButton
            label="断开"
            variant="ghost"
            size="sm"
            disabled={busy}
            onPress={handleDisconnect}
          />
        ) : null}
      </View>

      {/* Quick chips & optional token toggle */}
      <View style={s.quickRow}>
        <Pressable
          onPress={() => {
            setEndpoint(DEFAULT_PROXYPIN_ENDPOINT);
            void handleConnect(DEFAULT_PROXYPIN_ENDPOINT, token);
          }}
          style={s.chip}
        >
          <Feather name="zap" size={12} color={STUDIO_COLORS.cyan} />
          <AppText style={s.chipText}>本机默认 :9127</AppText>
        </Pressable>

        {presets.map((preset) => (
          <Pressable
            key={preset.id}
            onPress={() => {
              setEndpoint(preset.endpoint);
              setToken(preset.token ?? "");
              void handleConnect(preset.endpoint, preset.token ?? "");
            }}
            style={s.chip}
          >
            <AppText style={s.chipText}>{preset.name}</AppText>
          </Pressable>
        ))}

        <Pressable onPress={() => setShowToken((v) => !v)} style={s.tokenToggle}>
          <Feather
            name={showToken ? "chevron-up" : "key"}
            size={12}
            color={STUDIO_COLORS.textMuted}
          />
          <AppText style={s.tokenToggleText}>
            {showToken ? "收起 Token" : token ? "已填 Token" : "Token（可选）"}
          </AppText>
        </Pressable>
      </View>

      {showToken ? (
        <AppTextInput
          value={token}
          onChangeText={setToken}
          placeholder="Bearer Token（本机 ProxyPin 通常留空）"
          placeholderTextColor={STUDIO_COLORS.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          style={s.tokenInput}
        />
      ) : null}

      {errorText ? <AppText style={s.errorText}>{errorText}</AppText> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    ...TYPO.cardTitle,
    color: STUDIO_COLORS.text,
  },
  subtitle: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.bg,
    color: STUDIO_COLORS.text,
    fontFamily: MONO_FONT,
    fontSize: 12,
  },
  quickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: SPACE.xs,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: STUDIO_COLORS.bg,
  },
  chipText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.cyan,
    fontWeight: "600",
  },
  tokenToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginLeft: "auto",
  },
  tokenToggleText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  tokenInput: {
    minHeight: 36,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: STUDIO_COLORS.bg,
    color: STUDIO_COLORS.text,
    fontFamily: MONO_FONT,
    fontSize: 12,
  },
  errorText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.danger,
  },
});
