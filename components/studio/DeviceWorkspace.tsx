import { Feather } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { DeviceOverviewSection } from "@/components/studio/DeviceOverviewSection";
import { McpBridgePanel } from "@/components/studio/McpBridgePanel";
import { ProxyPinConnectBar } from "@/components/studio/ProxyPinConnectBar";
import { ProxyPinPanel } from "@/components/studio/ProxyPinPanel";
import { AppText } from "@/components/ui/app-text";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { Block, BlockType, DevicePlugins } from "@/lib/autojs/models";
import type { DeviceSummary } from "@/lib/mcp/device-info";
import { isProxypinSession } from "@/lib/mcp/proxypin";
import type { McpSession } from "@/lib/mcp/session";

export type DeviceWorkspaceProps = {
  visible: boolean;
  bridgeReady: boolean;
  session: McpSession | null;
  proxypinSession: McpSession | null;
  plugins: DevicePlugins;
  deviceSummary: DeviceSummary;
  refreshing: boolean;
  refreshSignal: number;
  onRefreshPlugins: () => void;
  onBridgeReady: (ready: boolean) => void;
  onSessionChanged: (session: McpSession | null) => void;
  onProxypinSessionChanged: (session: McpSession | null) => void;
  onDeviceInfoUpdated: (result: unknown) => void;
  onPluginsRefreshingChange: (refreshing: boolean) => void;
  onNotice: (message: string, tone?: "info" | "success" | "warn" | "error") => void;
  onUseInAi: (prompt: string) => void;
  onInsertRequestBlock?: (block: { type: BlockType; params: Block["params"] }) => void;
};

type DeviceSubTab = "bridge" | "overview" | "proxypin";

export function DeviceWorkspace({
  visible,
  bridgeReady,
  session,
  proxypinSession,
  plugins,
  deviceSummary,
  refreshing,
  refreshSignal,
  onRefreshPlugins,
  onBridgeReady,
  onSessionChanged,
  onProxypinSessionChanged,
  onDeviceInfoUpdated,
  onPluginsRefreshingChange,
  onNotice,
  onUseInAi,
  onInsertRequestBlock,
}: DeviceWorkspaceProps) {
  const [subTab, setSubTab] = useState<DeviceSubTab>("bridge");

  const effectiveProxypinSession =
    proxypinSession ??
    (session && isProxypinSession(session.endpoint, session.tools) ? session : null);
  const isProxypinOnline = Boolean(effectiveProxypinSession);

  return (
    <View style={visible ? s.root : s.hidden}>
      {visible ? (
        <>
          {/* Dual-Channel Connection Status Banner (AutoJs6 MCP + ProxyPin MCP) */}
          <View style={s.statusBanner}>
            <View style={s.dualRow}>
              <Pressable
                onPress={() => setSubTab("bridge")}
                style={[s.channelCard, subTab === "bridge" && s.channelCardActive]}
              >
                <View
                  style={[
                    s.statusIcon,
                    { backgroundColor: bridgeReady ? STUDIO_COLORS.accentSoft : STUDIO_COLORS.bg },
                  ]}
                >
                  <Feather
                    name="smartphone"
                    size={16}
                    color={bridgeReady ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted}
                  />
                </View>
                <View style={s.statusTextWrap}>
                  <AppText style={s.channelLabel} numberOfLines={1}>
                    AutoJs6 手机
                  </AppText>
                  <AppText
                    style={[
                      s.channelState,
                      { color: bridgeReady ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {bridgeReady ? deviceSummary.model || "已连接" : "未连接"}
                  </AppText>
                </View>
              </Pressable>

              <Pressable
                onPress={() => setSubTab("proxypin")}
                style={[s.channelCard, subTab === "proxypin" && s.channelCardActive]}
              >
                <View
                  style={[
                    s.statusIcon,
                    {
                      backgroundColor: isProxypinOnline
                        ? "rgba(94,234,212,0.14)"
                        : STUDIO_COLORS.bg,
                    },
                  ]}
                >
                  <Feather
                    name="radio"
                    size={16}
                    color={isProxypinOnline ? STUDIO_COLORS.cyan : STUDIO_COLORS.textMuted}
                  />
                </View>
                <View style={s.statusTextWrap}>
                  <AppText style={s.channelLabel} numberOfLines={1}>
                    ProxyPin 抓包
                  </AppText>
                  <AppText
                    style={[
                      s.channelState,
                      { color: isProxypinOnline ? STUDIO_COLORS.cyan : STUDIO_COLORS.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {isProxypinOnline
                      ? `已连接 · ${effectiveProxypinSession?.tools.length ?? 0} 工具`
                      : "点此独立连接"}
                  </AppText>
                </View>
              </Pressable>
            </View>
          </View>

          {/* Always-visible Segmented Sub-tabs */}
          <View style={s.segment}>
            <Pressable
              onPress={() => setSubTab("bridge")}
              style={[s.segBtn, subTab === "bridge" && s.segBtnActive]}
            >
              <View style={s.segInner}>
                {bridgeReady ? (
                  <View style={[s.dot, { backgroundColor: STUDIO_COLORS.accent }]} />
                ) : null}
                <AppText style={[s.segText, subTab === "bridge" && s.segTextActive]}>
                  AutoJs6 连接
                </AppText>
              </View>
            </Pressable>
            <Pressable
              onPress={() => setSubTab("overview")}
              style={[s.segBtn, subTab === "overview" && s.segBtnActive]}
            >
              <AppText style={[s.segText, subTab === "overview" && s.segTextActive]}>
                设备与插件
              </AppText>
            </Pressable>
            <Pressable
              onPress={() => setSubTab("proxypin")}
              style={[s.segBtn, subTab === "proxypin" && s.segBtnActive]}
            >
              <View style={s.segInner}>
                {isProxypinOnline ? (
                  <View style={[s.dot, { backgroundColor: STUDIO_COLORS.cyan }]} />
                ) : null}
                <AppText style={[s.segText, subTab === "proxypin" && s.segTextActive]}>
                  ProxyPin 抓包
                </AppText>
              </View>
            </Pressable>
          </View>
        </>
      ) : null}

      {/* Keep McpBridgePanel mounted so auto-connect & AutoJs6 session lifecycle remain intact */}
      <McpBridgePanel
        visible={visible && subTab === "bridge"}
        refreshSignal={refreshSignal}
        onBridgeReady={onBridgeReady}
        onSessionChanged={onSessionChanged}
        onDeviceInfoUpdated={onDeviceInfoUpdated}
        onPluginsRefreshingChange={onPluginsRefreshingChange}
        onNotice={onNotice}
      />

      {visible && subTab === "overview" ? (
        <DeviceOverviewSection
          bridgeReady={bridgeReady}
          session={session}
          plugins={plugins}
          deviceSummary={deviceSummary}
          refreshing={refreshing}
          onRefreshPlugins={onRefreshPlugins}
        />
      ) : null}

      {visible && subTab === "proxypin" ? (
        <View style={s.proxypinWrap}>
          <ProxyPinConnectBar
            proxypinSession={proxypinSession}
            sharedBridgeSession={session}
            onProxypinSessionChanged={onProxypinSessionChanged}
            onNotice={onNotice}
          />
          {effectiveProxypinSession ? (
            <ProxyPinPanel
              key={effectiveProxypinSession.endpoint}
              session={effectiveProxypinSession}
              onNotice={onNotice}
              onUseInAi={onUseInAi}
              onInsertRequestBlock={onInsertRequestBlock}
            />
          ) : (
            <View style={s.guideCard}>
              <View style={s.guideHeader}>
                <Feather name="info" size={14} color={STUDIO_COLORS.cyan} />
                <AppText style={s.guideTitle}>如何开启 ProxyPin MCP</AppText>
              </View>
              <AppText style={s.guideBody}>
                1. 在手机或电脑上打开 ProxyPin，进入「设置」并开启 MCP 服务（默认端口 9127）。
              </AppText>
              <AppText style={s.guideBody}>
                2. 点击上方「连接」或「本机默认 :9127」，即可与 AutoJs6
                并行在线，实时查看抓包流量并一键生成请求代码。
              </AppText>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    gap: SPACE.md,
  },
  hidden: {
    display: "none",
  },
  statusBanner: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: SPACE.sm,
  },
  dualRow: {
    flexDirection: "row",
    gap: SPACE.sm,
  },
  channelCard: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    padding: SPACE.sm,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.bg,
  },
  channelCardActive: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  statusIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  channelLabel: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    fontWeight: "600",
  },
  channelState: {
    fontSize: 13,
    fontWeight: "700",
  },
  segment: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 4,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  segBtnActive: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  segInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  segText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    fontWeight: "600",
  },
  segTextActive: {
    color: STUDIO_COLORS.text,
  },
  proxypinWrap: {
    gap: SPACE.md,
  },
  guideCard: {
    backgroundColor: STUDIO_COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: SPACE.md,
    gap: SPACE.xs,
  },
  guideHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  guideTitle: {
    ...TYPO.caption,
    color: STUDIO_COLORS.text,
    fontWeight: "700",
  },
  guideBody: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    lineHeight: 18,
  },
});
