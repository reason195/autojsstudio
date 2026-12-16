import { Feather } from "@expo/vector-icons";
import { useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { BlockLineRange } from "@/lib/autojs/codegen";
import type { Diagnostic, Project } from "@/lib/autojs/models";
import { describeBlock, flattenBlocks } from "@/lib/studio/block-editor";

export type DiagnosePanelProps = {
  diagnostics: Diagnostic[];
  code: string;
  blockRanges?: Record<string, BlockLineRange>;
  project: Project;
  bridgeReady: boolean;
  pluginsRefreshing?: boolean;
  onLocateBlock: (blockId: string) => void;
  onRefreshPlugins: () => void;
  onFixWithAi: (prompt: string) => void;
  onOpenDevice?: () => void;
};

function findClosestBlockIdForLine(
  line: number | undefined,
  blockRanges: Record<string, BlockLineRange> | undefined,
): string | null {
  if (!line || !blockRanges) return null;
  let bestId: string | null = null;
  let bestSpan = Number.POSITIVE_INFINITY;

  for (const [blockId, range] of Object.entries(blockRanges)) {
    if (line >= range.startLine && line <= range.endLine) {
      const span = range.endLine - range.startLine;
      if (span < bestSpan) {
        bestSpan = span;
        bestId = blockId;
      }
    }
  }
  return bestId;
}

function buildAiFixPrompt(diagnostics: Diagnostic[]): string {
  const lines = diagnostics.slice(0, 8).map((item, idx) => {
    const loc = item.line ? `L${item.line}` : "全局";
    const fix = item.fix ? `（建议：${item.fix}）` : "";
    return `${idx + 1}. [${item.severity}/${item.code}@${loc}] ${item.message}${fix}`;
  });
  return ["请在不改变脚本核心业务目标的前提下，修复以下静态诊断问题：", ...lines].join("\n");
}

const DIAG_CODE_LABELS: Record<string, string> = {
  JS_PARSE_ERROR: "语法解析失败",
  SCOPE_ANALYSIS_LIMIT: "作用域分析边界",
  CONST_REASSIGN: "常量重赋值",
  GLOBAL_SHADOW: "内置 API 遮蔽",
  MATCHES_WHOLE_STRING: "Matches 整串误用",
  UNDECLARED_ASSIGNMENT: "未声明赋值",
  UNDEFINED_IDENTIFIER: "未声明标识符",
  PLUGIN_MISSING: "插件缺失",
  PLUGIN_UNKNOWN: "插件状态未知",
  LOOP_NEVER_EXITS: "循环缺少退出",
  LOOP_GUARD: "循环缺少等待/上限",
  UNREACHABLE_CODE: "不可达代码",
  IMAGE_LEAK: "图像未回收",
  STATIC_LIMIT: "静态分析边界",
};

function formatDiagCodeLabel(code: string): string {
  const cn = DIAG_CODE_LABELS[code];
  return cn ? `${cn} · ${code}` : code;
}

export function DiagnosePanel({
  diagnostics,
  code,
  blockRanges,
  project,
  bridgeReady,
  pluginsRefreshing = false,
  onLocateBlock,
  onRefreshPlugins,
  onFixWithAi,
  onOpenDevice,
}: DiagnosePanelProps) {
  const codeLines = useMemo(() => code.split("\n"), [code]);
  const blockMap = useMemo(
    () => new Map(flattenBlocks(project.root).map((block) => [block.id, block])),
    [project.root],
  );

  const errorCount = useMemo(
    () => diagnostics.filter((d) => d.severity === "ERROR").length,
    [diagnostics],
  );
  const warnCount = diagnostics.length - errorCount;

  return (
    <View style={s.root}>
      <StudioCard
        eyebrow="PRE-RUN DIAGNOSTICS"
        title="静态诊断"
        subtitle="对齐 AutoJs6 6.8.1：const 重赋值、内置 API 遮蔽、*Matches 整串误用、插件依赖、循环保护与图像回收。"
        right={
          diagnostics.length > 0 ? (
            <StudioButton
              label="带诊断给 AI 修复"
              variant="primary"
              size="sm"
              icon="zap"
              onPress={() => onFixWithAi(buildAiFixPrompt(diagnostics))}
            />
          ) : (
            <StatusBadge label="全部通过" tone="online" icon="check-circle" />
          )
        }
      >
        <View style={s.summaryRow}>
          <StatusBadge
            label={`${errorCount} 错误`}
            tone={errorCount > 0 ? "error" : "neutral"}
            icon="alert-circle"
          />
          <StatusBadge
            label={`${warnCount} 警告`}
            tone={warnCount > 0 ? "warn" : "neutral"}
            icon="alert-triangle"
          />
          <StatusBadge
            label={bridgeReady ? "已同步设备插件" : "离线插件推测"}
            tone={bridgeReady ? "online" : "offline"}
            dot
          />
        </View>
      </StudioCard>

      {diagnostics.length === 0 ? (
        <StudioCard tone="accent">
          <View style={s.passBox}>
            <View style={s.passIconWrap}>
              <Feather name="check-circle" size={26} color={STUDIO_COLORS.accent} />
            </View>
            <AppText style={s.passTitle}>静态检查全部通过</AppText>
            <AppText style={s.passSubtitle}>
              0 错误 · 0 警告。当前脚本未命中已知语法或运行时风险规则，可在设备端验证执行效果。
            </AppText>
          </View>
        </StudioCard>
      ) : (
        <View style={s.list}>
          {diagnostics.map((item, idx) => {
            const isError = item.severity === "ERROR";
            const accentColor = isError ? STUDIO_COLORS.danger : STUDIO_COLORS.warn;
            const matchedBlockId = findClosestBlockIdForLine(item.line, blockRanges);
            const matchedBlock = matchedBlockId ? blockMap.get(matchedBlockId) : undefined;
            const matchedTitle = matchedBlock ? describeBlock(matchedBlock).title : null;
            const isPluginUnknown = item.code === "PLUGIN_UNKNOWN";

            const contextStart = item.line ? Math.max(1, item.line - 1) : 0;
            const contextEnd = item.line ? Math.min(codeLines.length, item.line + 1) : 0;
            const snippetLines =
              item.line && contextStart <= contextEnd
                ? codeLines.slice(contextStart - 1, contextEnd).map((text, offset) => ({
                    lineNumber: contextStart + offset,
                    text,
                    isTarget: contextStart + offset === item.line,
                  }))
                : [];

            return (
              <View
                key={`${item.code}-${item.line ?? "global"}-${idx}`}
                style={[s.diagCard, { borderLeftColor: accentColor }]}
              >
                <View style={s.diagHead}>
                  <View style={s.diagMeta}>
                    <StatusBadge label={item.severity} tone={isError ? "error" : "warn"} />
                    <AppText style={[s.diagCode, { color: accentColor }]}>
                      {formatDiagCodeLabel(item.code)}
                    </AppText>
                  </View>
                  {item.line ? <AppText style={s.lineBadge}>L{item.line}</AppText> : null}
                </View>

                <AppText style={s.diagMessage}>{item.message}</AppText>

                {snippetLines.length > 0 ? (
                  <View style={s.snippetBox}>
                    <ScrollView
                      horizontal
                      nestedScrollEnabled
                      showsHorizontalScrollIndicator={false}
                    >
                      <View style={s.snippetInner}>
                        {snippetLines.map((row) => (
                          <View
                            key={row.lineNumber}
                            style={[
                              s.snippetLine,
                              row.isTarget && {
                                backgroundColor: isError
                                  ? STUDIO_COLORS.dangerSoft
                                  : STUDIO_COLORS.warnSoft,
                              },
                            ]}
                          >
                            <AppText
                              style={[
                                s.snippetLineNum,
                                row.isTarget && { color: accentColor, fontWeight: "700" },
                              ]}
                            >
                              {row.lineNumber}
                            </AppText>
                            <AppText style={s.snippetCode}>{row.text || " "}</AppText>
                          </View>
                        ))}
                      </View>
                    </ScrollView>
                  </View>
                ) : null}

                {item.fix ? (
                  <View style={s.fixRow}>
                    <Feather
                      name="corner-down-right"
                      size={13}
                      color={STUDIO_COLORS.textSecondary}
                    />
                    <AppText style={s.fixText}>{item.fix}</AppText>
                  </View>
                ) : null}

                {matchedBlockId || isPluginUnknown ? (
                  <View style={s.diagActions}>
                    {matchedBlockId ? (
                      <StudioButton
                        label={matchedTitle ? `定位积木：${matchedTitle}` : "定位积木"}
                        variant="secondary"
                        size="sm"
                        iconRight="arrow-right"
                        onPress={() => onLocateBlock(matchedBlockId)}
                      />
                    ) : null}
                    {isPluginUnknown ? (
                      bridgeReady ? (
                        <StudioButton
                          label="刷新插件状态"
                          variant="secondary"
                          size="sm"
                          icon="refresh-cw"
                          loading={pluginsRefreshing}
                          onPress={onRefreshPlugins}
                        />
                      ) : onOpenDevice ? (
                        <StudioButton
                          label="去连接手机"
                          variant="ghost"
                          size="sm"
                          icon="smartphone"
                          onPress={onOpenDevice}
                        />
                      ) : null
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    gap: SPACE.md,
  },
  summaryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  passBox: {
    alignItems: "center",
    paddingVertical: SPACE.lg,
    paddingHorizontal: SPACE.md,
    gap: SPACE.sm,
  },
  passIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: STUDIO_COLORS.accentSoft,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderAccent,
    alignItems: "center",
    justifyContent: "center",
  },
  passTitle: {
    ...TYPO.cardTitle,
    color: STUDIO_COLORS.text,
  },
  passSubtitle: {
    ...TYPO.label,
    fontWeight: "400",
    color: STUDIO_COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 19,
    maxWidth: 360,
  },
  list: {
    gap: SPACE.md,
  },
  diagCard: {
    backgroundColor: STUDIO_COLORS.surface,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderLeftWidth: 3,
    borderRadius: RADIUS.lg,
    padding: SPACE.lg,
    gap: SPACE.sm,
  },
  diagHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  diagMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexShrink: 1,
  },
  diagCode: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    fontWeight: "700",
  },
  lineBadge: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textSecondary,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  diagMessage: {
    ...TYPO.body,
    color: STUDIO_COLORS.text,
  },
  snippetBox: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.sm,
    paddingVertical: 6,
    overflow: "hidden",
  },
  snippetInner: {
    minWidth: "100%",
  },
  snippetLine: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACE.sm,
    paddingVertical: 2,
    gap: SPACE.sm,
  },
  snippetLineNum: {
    ...TYPO.code,
    color: STUDIO_COLORS.textMuted,
    minWidth: 26,
    textAlign: "right",
  },
  snippetCode: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
    paddingRight: SPACE.md,
  },
  fixRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  fixText: {
    ...TYPO.label,
    fontWeight: "400",
    color: STUDIO_COLORS.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
  diagActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
  },
});
