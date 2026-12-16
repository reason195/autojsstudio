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
  flow: "Flow (6.8+)",
  mail: "邮件 (3-Stamp)",
  docs: "离线文档",
};

function isOlderAutoJsVersion(versionText?: string): boolean {
  if (!versionText) return false;
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(versionText);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3] ?? 0);
  return major < 6 || (major === 6 && (minor < 8 || (minor === 8 && patch < 1)));
}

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
    deviceSummary.autoJs ? { icon: "layers", label: `AutoJs6 ${deviceSummary.autoJs}` } : null,
    deviceSummary.accessibility
      ? { icon: "shield", label: `无障碍：${deviceSummary.accessibility}` }
      : null,
  ];
  const summaryItems = rawSummaryItems.filter((item): item is SummaryChipItem => item !== null);

  const isProxypin = Boolean(session && isProxypinSession(session.endpoint, session.tools));
  const versionTooOld = isOlderAutoJsVersion(deviceSummary.autoJs);

  return (
    <StudioCard
      eyebrow="DEVICE & PLUGINS"
      title="设备概览与插件能力"
      subtitle={
        bridgeReady && session
          ? `${session.mode} · ${session.protocolVersion} · ${session.tools.length} 个工具`
          : "等待连接手机 AutoJs6 MCP 服务器"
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
              : "在手机打开 AutoJs6 → 抽屉/插件 → MCP 服务器并连接后，将自动读取设备型号、系统版本与插件状态。"}
          </AppText>
        </View>
      )}

      {versionTooOld ? (
        <View style={s.versionWarnBox}>
          <Feather name="alert-triangle" size={14} color={STUDIO_COLORS.warn} />
          <AppText style={s.versionWarnText}>
            检测到手机端 AutoJs6 版本较旧（{deviceSummary.autoJs}），建议升级至 6.8.1 及 MCP
            Server v1.4.0，以完整支持新版选择器、Flow 异步链与结构化错误提示。
          </AppText>
        </View>
      ) : null}

      <View style={s.divider} />

      <View style={s.pluginHeader}>
        <AppText style={s.sectionLabel}>AutoJs6 插件与能力</AppText>
        <StatusBadge
          tone={isProxypin ? "online" : "neutral"}
          dot={isProxypin}
          label={isProxypin ? "ProxyPin 已识别" : "AutoJs6 6.8.1 对齐"}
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
        仅当 Bridge 明确返回插件字段时更新状态；缺失项可在手机「AutoJs6 → 插件中心」安装并授权。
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
  versionWarnBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    backgroundColor: STUDIO_COLORS.warnSoft,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.warn,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
  },
  versionWarnText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.text,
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
