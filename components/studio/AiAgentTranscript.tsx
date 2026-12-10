import { Feather } from "@expo/vector-icons";
import { useRef, type ComponentRef } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { AgentEvent, AgentToolCallLog } from "@/lib/autojs/mcp-agent";
import { formatJson, truncate } from "@/lib/shared/json";

export type UiEvent = AgentEvent | { type: "user"; content: string };

type AgentTranscriptProps = {
  events: UiEvent[];
  turnCount: number;
  running: boolean;
  canClear: boolean;
  onClear: () => void;
};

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
    call.status === "ok" ? "check-circle" : call.status === "error" ? "alert-circle" : "loader";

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
          label={call.status === "running" ? "执行中" : call.status === "ok" ? "完成" : "失败"}
          tone={call.status === "ok" ? "online" : call.status === "error" ? "error" : "warn"}
        />
      </View>
      <AppText style={s.codeBlock}>{formatJson(call.arguments ?? call.argumentsText, 700)}</AppText>
      {call.resultText ? (
        <AppText style={s.toolResult}>{truncate(call.resultText, 900)}</AppText>
      ) : null}
      {call.error ? <AppText style={s.errorText}>{call.error}</AppText> : null}
    </View>
  );
}

export function AgentTranscript({
  events,
  turnCount,
  running,
  canClear,
  onClear,
}: AgentTranscriptProps) {
  const transcriptRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  return (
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
            disabled={running || !canClear}
            onPress={onClear}
          />
        </View>
      }
    >
      <ScrollView
        ref={transcriptRef}
        nestedScrollEnabled
        style={s.transcript}
        contentContainerStyle={s.transcriptContent}
        onContentSizeChange={() => transcriptRef.current?.scrollToEnd({ animated: true })}
      >
        {events.length === 0 ? (
          <View style={s.emptyBox}>
            <Feather name="terminal" size={20} color={STUDIO_COLORS.textMuted} />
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
              return <ToolEventCard key={`tool-${event.call.id}`} call={event.call} />;
            }
            if (event.type === "notice") {
              return (
                <View key={`notice-${index}`} style={s.noticeRow}>
                  <Feather name="info" size={14} color={STUDIO_COLORS.warn} />
                  <AppText style={s.noticeText}>{event.message}</AppText>
                </View>
              );
            }
            return (
              <View key={`error-${index}`} style={s.noticeRow}>
                <Feather name="alert-triangle" size={14} color={STUDIO_COLORS.danger} />
                <AppText style={s.errorText}>{event.message}</AppText>
              </View>
            );
          })
        )}
      </ScrollView>
    </StudioCard>
  );
}

const s = StyleSheet.create({
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
  },
  transcriptActions: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  transcript: { maxHeight: 380 },
  transcriptContent: { gap: SPACE.sm },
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
  emptyTitle: { ...TYPO.bodyMedium, color: STUDIO_COLORS.text },
  emptyDesc: { ...TYPO.caption, color: STUDIO_COLORS.textSecondary, textAlign: "center" },
  userBubble: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: 4,
  },
  userLabel: { ...TYPO.eyebrow, color: STUDIO_COLORS.cyan },
  assistantBubble: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: 4,
  },
  assistantLabel: { ...TYPO.eyebrow, color: STUDIO_COLORS.accent },
  messageText: { ...TYPO.body, color: STUDIO_COLORS.text },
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
  toolName: { ...TYPO.code, fontWeight: "700", flexShrink: 1 },
  codeBlock: { ...TYPO.code, color: STUDIO_COLORS.codeText },
  toolResult: {
    ...TYPO.code,
    color: STUDIO_COLORS.textSecondary,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
    paddingTop: SPACE.sm,
  },
  noticeRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 },
  noticeText: { ...TYPO.caption, color: STUDIO_COLORS.warn, flex: 1 },
  errorText: { ...TYPO.caption, color: STUDIO_COLORS.danger, flex: 1 },
});
