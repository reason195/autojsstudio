import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, Switch, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { AiServiceProfile } from "@/lib/autojs/ai-service-store";
import type { McpSession } from "@/lib/mcp/session";

const ROUND_PRESETS = [6, 10, 16] as const;

type AgentConfigProps = {
  expanded: boolean;
  profiles: AiServiceProfile[];
  profile?: AiServiceProfile;
  session: McpSession | null;
  modelOptions: { value: string; label: string; mono: boolean }[];
  loadingModels: boolean;
  modelNotice: string;
  running: boolean;
  autoExecute: boolean;
  maxRounds: number;
  onToggle: () => void;
  onChooseProfile: (id: string) => void;
  onChooseModel: (model: string) => void;
  onLoadModels: () => void;
  onChangeMaxRounds: (rounds: number) => void;
  onChangeAutoExecute: (enabled: boolean) => void;
  onOpenAiSettings: () => void;
};

export function AgentConfig({
  expanded,
  profiles,
  profile,
  session,
  modelOptions,
  loadingModels,
  modelNotice,
  running,
  autoExecute,
  maxRounds,
  onToggle,
  onChooseProfile,
  onChooseModel,
  onLoadModels,
  onChangeMaxRounds,
  onChangeAutoExecute,
  onOpenAiSettings,
}: AgentConfigProps) {
  return (
    <StudioCard padded={false}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={expanded ? "收起助手配置" : "展开助手配置"}
        style={({ pressed }) => [s.configSummaryRow, pressed && s.configSummaryPressed]}
      >
        <View style={s.configSummaryLeft}>
          <Feather name="cpu" size={15} color={STUDIO_COLORS.accent} />
          <View style={s.configSummaryText}>
            <AppText style={s.configTitle} numberOfLines={1}>
              {profile ? `${profile.name} · ${profile.model}` : "未配置 AI 服务（点击设置）"}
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
            name={expanded ? "chevron-up" : "chevron-down"}
            size={18}
            color={STUDIO_COLORS.textSecondary}
          />
        </View>
      </Pressable>

      {expanded ? (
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
                onChange={onChooseProfile}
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
                onOpen={onLoadModels}
                onChange={onChooseModel}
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
            <View style={s.flex}>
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
                    onPress={() => onChangeMaxRounds(step)}
                    style={[s.roundChip, active && s.roundChipActive]}
                  >
                    <AppText style={[s.roundChipText, active && s.roundChipTextActive]}>
                      {step}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={s.switchRow}>
            <View style={s.flex}>
              <AppText style={s.label}>自动执行 MCP 工具</AppText>
              <AppText style={s.captionText}>
                允许 AI 直接调用设备工具，可随时点击「停止」中断
              </AppText>
            </View>
            <Switch
              value={autoExecute}
              onValueChange={onChangeAutoExecute}
              trackColor={{
                false: STUDIO_COLORS.surfaceHover,
                true: STUDIO_COLORS.borderAccent,
              }}
              thumbColor={autoExecute ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted}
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
  );
}

const s = StyleSheet.create({
  configSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  configSummaryPressed: { backgroundColor: STUDIO_COLORS.surfaceHover },
  configSummaryLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  configSummaryText: { flex: 1, minWidth: 0 },
  configSummaryRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexShrink: 0,
  },
  configTitle: { ...TYPO.bodyMedium, color: STUDIO_COLORS.text },
  configSub: { ...TYPO.caption, color: STUDIO_COLORS.textSecondary, marginTop: 2 },
  configBody: {
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
    padding: SPACE.lg,
    gap: SPACE.md,
  },
  configFooter: { flexDirection: "row", justifyContent: "flex-end" },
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
  flex: { flex: 1 },
  label: { ...TYPO.label, color: STUDIO_COLORS.text },
  captionText: { ...TYPO.caption, color: STUDIO_COLORS.textSecondary },
  roundGroup: { flexDirection: "row", gap: 6 },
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
  roundChipText: { ...TYPO.buttonSm, color: STUDIO_COLORS.textSecondary },
  roundChipTextActive: { color: STUDIO_COLORS.accent },
});
