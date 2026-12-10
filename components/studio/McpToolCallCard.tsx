import { Feather } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import { StudioButton } from "@/components/ui/studio-button";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { isWriteLikeTool, type McpTool, type SimpleSchemaField } from "@/lib/mcp/client";
import { isMultilineStringField, type FormDraft } from "@/lib/mcp/tool-form";
import { formatJson } from "@/lib/shared/json";

export type StatusTone = "muted" | "warn" | "error" | "ok";

export function InlineAlert({ message, tone }: { message: string; tone: StatusTone }) {
  const palette =
    tone === "error"
      ? {
          fg: STUDIO_COLORS.danger,
          bg: STUDIO_COLORS.dangerSoft,
          border: STUDIO_COLORS.dangerBorder,
          icon: "alert-circle" as const,
        }
      : tone === "warn"
        ? {
            fg: STUDIO_COLORS.warn,
            bg: STUDIO_COLORS.warnSoft,
            border: STUDIO_COLORS.warnBorder,
            icon: "alert-triangle" as const,
          }
        : tone === "ok"
          ? {
              fg: STUDIO_COLORS.accent,
              bg: STUDIO_COLORS.accentSoft,
              border: STUDIO_COLORS.borderAccent,
              icon: "check-circle" as const,
            }
          : {
              fg: STUDIO_COLORS.textSecondary,
              bg: STUDIO_COLORS.surfaceElevated,
              border: STUDIO_COLORS.border,
              icon: "info" as const,
            };

  return (
    <View style={[s.alertBox, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Feather name={palette.icon} size={14} color={palette.fg} style={s.alertIcon} />
      <AppText style={[s.alertText, { color: palette.fg }]}>{message}</AppText>
    </View>
  );
}

type ToolCallCardProps = {
  tool: McpTool;
  fields: SimpleSchemaField[];
  hasComplexFields: boolean;
  inputMode: "form" | "json";
  argsText: string;
  formDraft: FormDraft;
  busy: boolean;
  onInputModeChange: (mode: "form" | "json") => void;
  onArgsTextChange: (text: string) => void;
  onFormFieldChange: (name: string, value: string | boolean) => void;
  onRun: () => void;
};

export function ToolCallCard({
  tool,
  fields,
  hasComplexFields,
  inputMode,
  argsText,
  formDraft,
  busy,
  onInputModeChange,
  onArgsTextChange,
  onFormFieldChange,
  onRun,
}: ToolCallCardProps) {
  return (
    <View style={s.toolPanel}>
      <View style={s.rowBetween}>
        <AppText style={s.monoTitle} numberOfLines={1}>
          {tool.name}
        </AppText>
        {fields.length > 0 ? (
          <View style={s.segmentedSm}>
            {(["form", "json"] as const).map((mode) => (
              <Pressable
                key={mode}
                onPress={() => onInputModeChange(mode)}
                style={[s.segItemSm, inputMode === mode && s.segItemActive]}
              >
                <AppText style={[s.segTextSm, inputMode === mode && s.segTextActive]}>
                  {mode === "form" ? "表单" : "JSON"}
                </AppText>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      {inputMode === "form" && fields.length > 0 ? (
        <View style={s.formStack}>
          {hasComplexFields ? (
            <InlineAlert
              message="此工具包含复杂嵌套参数，完整配置可切换至右上角 JSON 视图编辑。"
              tone="muted"
            />
          ) : null}
          {fields.map((field) => (
            <View key={field.name} style={s.fieldGroup}>
              {field.type === "boolean" ? (
                <View style={s.switchRow}>
                  <View style={s.fieldBody}>
                    <AppText style={s.fieldName}>
                      {field.name}
                      {field.required ? <AppText style={s.reqMark}> *</AppText> : null}
                    </AppText>
                    {field.description ? (
                      <AppText style={s.fieldDesc}>{field.description}</AppText>
                    ) : null}
                  </View>
                  <Switch
                    value={Boolean(formDraft[field.name])}
                    onValueChange={(value) => onFormFieldChange(field.name, value)}
                    trackColor={{
                      false: STUDIO_COLORS.surfaceElevated,
                      true: STUDIO_COLORS.borderAccent,
                    }}
                    thumbColor={
                      formDraft[field.name] ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted
                    }
                  />
                </View>
              ) : field.type === "enum" && field.enumValues ? (
                <Select
                  label={`${field.name}${field.required ? " *" : ""}`}
                  title={`选择 ${field.name}`}
                  value={
                    typeof formDraft[field.name] === "string" && formDraft[field.name] !== ""
                      ? String(formDraft[field.name])
                      : undefined
                  }
                  options={field.enumValues.map((item) => ({
                    value: String(item),
                    label: String(item),
                    mono: true,
                  }))}
                  placeholder={field.description || "请选择…"}
                  onChange={(value) => onFormFieldChange(field.name, value)}
                />
              ) : (
                <>
                  <AppText style={s.fieldName}>
                    {field.name}
                    {field.required ? <AppText style={s.reqMark}> *</AppText> : null}
                    <AppText style={s.fieldTypeTag}> · {field.type}</AppText>
                  </AppText>
                  {field.description ? (
                    <AppText style={s.fieldDesc}>{field.description}</AppText>
                  ) : null}
                  <AppTextInput
                    value={
                      typeof formDraft[field.name] === "string" ? String(formDraft[field.name]) : ""
                    }
                    onChangeText={(value) => onFormFieldChange(field.name, value)}
                    keyboardType={
                      field.type === "number" || field.type === "integer" ? "numeric" : "default"
                    }
                    multiline={field.type === "string" && isMultilineStringField(field.name)}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder={
                      field.defaultValue !== undefined
                        ? `默认：${String(field.defaultValue)}`
                        : `输入 ${field.name}`
                    }
                    placeholderTextColor={STUDIO_COLORS.textMuted}
                    style={[
                      s.input,
                      field.type === "string" &&
                        isMultilineStringField(field.name) &&
                        s.multilineInput,
                    ]}
                  />
                </>
              )}
            </View>
          ))}
        </View>
      ) : (
        <AppTextInput
          value={argsText}
          onChangeText={onArgsTextChange}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          placeholder="{}"
          placeholderTextColor={STUDIO_COLORS.textMuted}
          style={s.jsonInput}
        />
      )}

      {isWriteLikeTool(tool.name) ? (
        <InlineAlert
          message="该工具可能产生设备写入、点击或脚本执行副作用，请确认参数后运行。"
          tone="warn"
        />
      ) : null}

      <StudioButton
        variant="primary"
        size="md"
        icon="play"
        label={`执行 ${tool.name}`}
        loading={busy}
        onPress={onRun}
      />
    </View>
  );
}

export function ToolResponse({ result, onCopy }: { result: unknown; onCopy: () => void }) {
  return (
    <View style={s.responseCard}>
      <View style={s.rowBetween}>
        <AppText style={s.eyebrowMuted}>BRIDGE RESPONSE</AppText>
        <StudioButton variant="ghost" size="sm" icon="copy" label="复制" onPress={onCopy} />
      </View>
      <ScrollView style={s.responseScroll} nestedScrollEnabled>
        <AppText selectable style={s.codeText}>
          {formatJson(result)}
        </AppText>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  alertBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
  },
  alertIcon: { marginTop: 2 },
  alertText: { ...TYPO.caption, flex: 1, lineHeight: 17 },
  toolPanel: {
    gap: SPACE.md,
    paddingTop: SPACE.xs,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  monoTitle: { ...TYPO.code, fontWeight: "700", color: STUDIO_COLORS.accent, flex: 1 },
  segmentedSm: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.codeBg,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    padding: 2,
  },
  segItemSm: {
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  segItemActive: { backgroundColor: STUDIO_COLORS.accentSoft },
  segTextSm: { ...TYPO.caption, fontWeight: "700", color: STUDIO_COLORS.textSecondary },
  segTextActive: { color: STUDIO_COLORS.accent },
  formStack: { gap: SPACE.md },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
    paddingVertical: 4,
  },
  fieldGroup: { gap: 6 },
  fieldBody: { flex: 1, minWidth: 0, gap: 2 },
  fieldName: { ...TYPO.label, fontFamily: MONO_FONT, color: STUDIO_COLORS.text },
  reqMark: { color: STUDIO_COLORS.danger },
  fieldTypeTag: { ...TYPO.caption, color: STUDIO_COLORS.textMuted, fontWeight: "400" },
  fieldDesc: { ...TYPO.caption, color: STUDIO_COLORS.textSecondary },
  input: {
    minHeight: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  multilineInput: {
    minHeight: 92,
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 18,
    textAlignVertical: "top",
  },
  jsonInput: {
    minHeight: 120,
    maxHeight: 240,
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    color: STUDIO_COLORS.codeText,
    ...TYPO.code,
    textAlignVertical: "top",
  },
  responseCard: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  eyebrowMuted: { ...TYPO.eyebrow, color: STUDIO_COLORS.textMuted },
  responseScroll: { maxHeight: 260 },
  codeText: { ...TYPO.code, color: STUDIO_COLORS.codeText },
});
