import { useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { DeviceRunResult } from "@/lib/autojs/models";

type ScriptPreviewProps = {
  code: string;
  scriptFilename: string;
  isWide: boolean;
  diagnosticErrorCount: number;
  diagnosticWarnCount: number;
  canRunOnDevice: boolean;
  runningOnDevice: boolean;
  deviceRunResult?: DeviceRunResult | null;
  onOpenDiagnose?: () => void;
  onCopyCode: () => void;
  onOpenExport: () => void;
  onOpenDevice: () => void;
  onRunOnDevice?: () => void;
};

export function ScriptPreview({
  code,
  scriptFilename,
  isWide,
  diagnosticErrorCount,
  diagnosticWarnCount,
  canRunOnDevice,
  runningOnDevice,
  deviceRunResult,
  onOpenDiagnose,
  onCopyCode,
  onOpenExport,
  onOpenDevice,
  onRunOnDevice,
}: ScriptPreviewProps) {
  const codeLines = useMemo(() => code.split("\n"), [code]);

  return (
    <View style={s.codeSection}>
      <View style={s.codeTopBar}>
        <View style={s.codeFileMeta}>
          <View style={s.codeDot} />
          <AppText style={s.codeFilename} numberOfLines={1}>
            {scriptFilename}
          </AppText>
          <AppText style={s.codeLineMeta}>{codeLines.length} 行</AppText>
        </View>
        <View style={s.codeTopActions}>
          {diagnosticErrorCount > 0 || diagnosticWarnCount > 0 ? (
            <StatusBadge
              label={
                diagnosticErrorCount > 0
                  ? `${diagnosticErrorCount} 错误`
                  : `${diagnosticWarnCount} 警告`
              }
              tone={diagnosticErrorCount > 0 ? "error" : "warn"}
              onPress={onOpenDiagnose}
            />
          ) : null}
          <StudioButton
            variant="ghost"
            size="sm"
            icon="copy"
            accessibilityLabel="复制代码"
            onPress={onCopyCode}
          />
          <StudioButton
            variant="ghost"
            size="sm"
            icon="share-2"
            accessibilityLabel="导出与分享脚本"
            onPress={onOpenExport}
          />
        </View>
      </View>

      <View style={s.codeFrame}>
        <ScrollView
          style={[s.codeScroll, isWide && s.codeScrollWide]}
          contentContainerStyle={s.codeScrollContent}
          nestedScrollEnabled
        >
          <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}>
            <View style={s.codeGrid}>
              <View style={s.gutter}>
                {codeLines.map((_line, index) => (
                  <AppText key={`ln-${index}`} style={s.lineNumber}>
                    {index + 1}
                  </AppText>
                ))}
              </View>
              <AppText selectable style={s.codeText}>
                {code}
              </AppText>
            </View>
          </ScrollView>
        </ScrollView>
      </View>

      <View style={s.runBar}>
        {canRunOnDevice && onRunOnDevice ? (
          <>
            <View style={s.runMeta}>
              {diagnosticErrorCount > 0 ? (
                <StatusBadge
                  label={`含 ${diagnosticErrorCount} 项诊断错误`}
                  tone="warn"
                  icon="alert-triangle"
                  onPress={onOpenDiagnose}
                />
              ) : (
                <StatusBadge label="MCP 就绪" tone="online" dot />
              )}
            </View>
            <StudioButton
              label={runningOnDevice ? "运行中…" : "在设备运行"}
              variant="primary"
              size="sm"
              icon="play"
              loading={runningOnDevice}
              onPress={onRunOnDevice}
            />
          </>
        ) : (
          <>
            <StatusBadge label="未连接可执行设备" tone="offline" dot />
            <StudioButton
              label="连接设备"
              variant="secondary"
              size="sm"
              icon="smartphone"
              onPress={onOpenDevice}
            />
          </>
        )}
      </View>

      {deviceRunResult ? (
        <View
          style={[
            s.runResultBox,
            {
              borderLeftColor: deviceRunResult.ok ? STUDIO_COLORS.accent : STUDIO_COLORS.danger,
            },
          ]}
        >
          <View style={s.runResultHead}>
            <AppText
              style={[
                s.runResultTitle,
                {
                  color: deviceRunResult.ok ? STUDIO_COLORS.accent : STUDIO_COLORS.danger,
                },
              ]}
            >
              {deviceRunResult.ok ? "设备执行返回" : "设备执行失败"}
            </AppText>
            {typeof deviceRunResult.elapsedMs === "number" ? (
              <AppText style={s.codeLineMeta}>{deviceRunResult.elapsedMs} ms</AppText>
            ) : null}
          </View>
          <ScrollView style={s.runResultScroll} nestedScrollEnabled>
            <AppText selectable style={s.runResultText}>
              {deviceRunResult.text}
            </AppText>
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  codeSection: {
    gap: SPACE.sm,
  },
  codeTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  codeFileMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flex: 1,
    minWidth: 140,
  },
  codeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: STUDIO_COLORS.accent,
  },
  codeFilename: {
    ...TYPO.label,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.text,
    flexShrink: 1,
  },
  codeLineMeta: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
  codeTopActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  codeFrame: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    overflow: "hidden",
  },
  codeScroll: {
    maxHeight: 340,
  },
  codeScrollWide: {
    maxHeight: 520,
  },
  codeScrollContent: {
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.sm,
  },
  codeGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.md,
  },
  gutter: {
    minWidth: 28,
    alignItems: "flex-end",
    paddingRight: SPACE.sm,
    borderRightWidth: 1,
    borderRightColor: STUDIO_COLORS.border,
  },
  lineNumber: {
    ...TYPO.code,
    color: STUDIO_COLORS.textMuted,
    textAlign: "right",
  },
  codeText: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
    paddingRight: SPACE.md,
  },
  runBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
  },
  runMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexShrink: 1,
  },
  runResultBox: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderLeftWidth: 3,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: 6,
  },
  runResultHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  runResultTitle: {
    ...TYPO.label,
    fontWeight: "700",
  },
  runResultScroll: {
    maxHeight: 140,
  },
  runResultText: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
  },
});
