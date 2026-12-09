import { Feather } from "@expo/vector-icons";
import { StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StatusBadge, type StatusBadgeTone } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { DevicePlugins, PluginName, PluginState } from "@/lib/autojs/models";
import type { DeviceSummary } from "@/lib/mcp/device-info";
import { isProxypinSession } from "@/lib/mcp/proxypin";
import type { McpSession } from "@/lib/mcp/session";

export type DeviceOverviewSectionProps = {
  bridgeReady: boolean;
  session: McpSession | null;
  plugins: DevicePlugins;
  deviceSummary: DeviceSummary;
  refreshing?: boolean;
  onRefreshPlugins?: () => void;
};

const PLUGIN_LABELS: Record<PluginName, string> = {
  ocr: "OCR",
  opencv: "OpenCV",
  barcode: "条码",
  yolo: "YOLO",
  flow: "Flow",
  mail: "邮件",
  docs: "Docs",
};

const PLUGIN_ORDER: readonly PluginName[] = [
  "ocr",
  "opencv",
  "barcode",
  "yolo",
  "flow",
  "mail",
  "docs",
];

function pluginBadgeMeta(state: PluginState): { tone: StatusBadgeTone; text: string } {
  if (state === "available") return { tone: "online", text: "已安装" };
  if (state === "missing") return { tone: "warn", text: "缺失" };
  return { tone: "neutral", text: "未知" };
}

type SummaryChipItem = {
  icon: "smartphone" | "cpu" | "battery" | "layers" | "shield";
  label: string;
};

export function DeviceOverviewSection({
  bridgeReady,
  session,
  plugins,
  deviceSummary,
  refreshing = false,
  onRefreshPlugins,
}: DeviceOverviewSectionProps) {
  const hasDeviceInfo = Boolean(
    deviceSummary.model ||
      deviceSummary.android ||
      deviceSummary.battery ||
      deviceSummary.autoJs ||
      deviceSummary.accessibility,
  );

  const rawSummaryItems: (SummaryChipItem | null)[] = [
    deviceSummary.model ? { icon: "smartphone", label: deviceSummary.model } : null,
    deviceSummary.android
      ? {
          icon: "cpu",
          label: `Android ${deviceSummary.android}${deviceSummary.sdk ? ` (API ${deviceSummary.sdk})` : ""}`,
        }
      : null,
    deviceSummary.battery
      ? {
          icon: "battery",
          label: `${deviceSummary.battery}${deviceSummary.charging ? ` · ${deviceSummary.charging}` : ""}`,
        }
      : null,
    deviceSummary.autoJs
      ? { icon: "layers", label: `AutoJs6 ${deviceSummary.autoJs}` }
      : null,
    deviceSummary.accessibility
      ? { icon: "shield", label: `无障碍：${deviceSummary.accessibility}` }
      : null,
  ];
  const summaryItems = rawSummaryItems.filter((item): item is SummaryChipItem => item !== null);

  const isProxypin = Boolean(session && isProxypinSession(session.endpoint, session.tools));

  return (
    <StudioCard
      eyebrow="DEVICE & PLUGINS"
      title="设备概览与插件能力"
      subtitle={
        bridgeReady && session
          ? `${session.mode} · ${session.protocolVersion} · ${session.tools.length} 个工具`
          : "等待连接 MCP Bridge"
      }
      right={
        <StudioButton
          variant="secondary"
          size="sm"
          icon="refresh-cw"
          label="刷新插件"
          loading={refreshing}
          disabled={!bridgeReady || !onRefreshPlugins}
          onPress={onRefreshPlugins}
        />
      }
    >
      {hasDeviceInfo ? (
        <View style={s.summaryGrid}>
          {summaryItems.map((item, idx) => (
            <View key={`${item.icon}-${idx}`} style={s.summaryChip}>
              <Feather name={item.icon} size={13} color={STUDIO_COLORS.cyan} />
              <AppText style={s.summaryText} numberOfLines={1}>
                {item.label}
              </AppText>
            </View>
          ))}
        </View>
      ) : (
        <View style={s.placeholderRow}>
          <Feather name="smartphone" size={14} color={STUDIO_COLORS.textMuted} />
          <AppText style={s.placeholderText}>
            {bridgeReady
              ? "已连接 Bridge；若设备支持 device_info，点右上角刷新即可读取。"
              : "连接 Bridge 后将自动读取设备型号、系统版本与插件状态。"}
          </AppText>
        </View>
      )}

      <View style={s.divider} />

      <View style={s.pluginHeader}>
        <AppText style={s.sectionLabel}>已探测插件</AppText>
        <StatusBadge
          tone={isProxypin ? "online" : "neutral"}
          dot={isProxypin}
          label={isProxypin ? "ProxyPin 已识别" : "屏幕拾取暂未接入"}
        />
      </View>

      <View style={s.pluginGrid}>
        {PLUGIN_ORDER.map((name) => {
          const meta = pluginBadgeMeta(plugins[name]);
          return (
            <StatusBadge
              key={name}
              tone={meta.tone}
              dot={plugins[name] === "available"}
              label={`${PLUGIN_LABELS[name]} · ${meta.text}`}
            />
          );
        })}
      </View>

      <AppText style={s.hintText}>
        仅当 Bridge 明确返回插件字段时更新状态；未上报项保持「未知」，不会臆测。
      </AppText>
    </StudioCard>
  );
}

const s = StyleSheet.create({
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  summaryChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md - 2,
    paddingVertical: 7,
    maxWidth: "100%",
  },
  summaryText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.text,
    fontWeight: "600",
    flexShrink: 1,
  },
  placeholderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingVertical: SPACE.xs,
  },
  placeholderText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    flex: 1,
    lineHeight: 17,
  },
  divider: {
    height: 1,
    backgroundColor: STUDIO_COLORS.border,
    marginVertical: SPACE.xs,
  },
  pluginHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  sectionLabel: {
    ...TYPO.label,
    color: STUDIO_COLORS.textSecondary,
  },
  pluginGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  hintText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
    lineHeight: 16,
  },
});
