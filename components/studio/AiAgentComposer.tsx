import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";

export const QUICK_PROMPTS: readonly { label: string; prompt: string }[] = [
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

type AgentComposerProps = {
  prompt: string;
  turnCount: number;
  running: boolean;
  error: string;
  canSend: boolean;
  onChangePrompt: (value: string) => void;
  onOpenAiSettings: () => void;
  onSend: () => void;
  onStop: () => void;
};

export function AgentComposer({
  prompt,
  turnCount,
  running,
  error,
  canSend,
  onChangePrompt,
  onOpenAiSettings,
  onSend,
  onStop,
}: AgentComposerProps) {
  return (
    <StudioCard eyebrow="COMMAND" title="发送任务">
      <View style={s.chipRow}>
        {QUICK_PROMPTS.map((chip) => (
          <Pressable
            key={chip.label}
            disabled={running}
            onPress={() => onChangePrompt(chip.prompt)}
            style={({ pressed }) => [
              s.quickChip,
              pressed && s.quickChipPressed,
              running && s.disabled,
            ]}
          >
            <Feather name="zap" size={12} color={STUDIO_COLORS.cyan} />
            <AppText style={s.quickChipText}>{chip.label}</AppText>
          </Pressable>
        ))}
      </View>

      <AppTextInput
        value={prompt}
        onChangeText={onChangePrompt}
        multiline
        editable={!running}
        placeholder={
          turnCount > 0 ? "继续追问或下达下一步设备操作…" : "描述要让 AI 在设备上执行的任务…"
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
            onPress={onStop}
          />
        ) : (
          <StudioButton
            label={turnCount > 0 ? "继续发送" : "执行任务"}
            variant="primary"
            size="md"
            icon="send"
            disabled={!canSend}
            onPress={onSend}
          />
        )}
      </View>
    </StudioCard>
  );
}

const s = StyleSheet.create({
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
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
  quickChipPressed: { opacity: 0.78 },
  quickChipText: { ...TYPO.caption, fontWeight: "700", color: STUDIO_COLORS.cyan },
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
  errorText: { ...TYPO.caption, color: STUDIO_COLORS.danger, flex: 1 },
  composerActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  disabled: { opacity: 0.45 },
});
