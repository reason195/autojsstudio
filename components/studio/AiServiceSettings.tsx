import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Switch, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { KeyboardAwareScrollView } from "@/components/ui/keyboard-aware";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { ToastBanner, type ToastTone } from "@/components/ui/toast-banner";
import {
  RADIUS,
  SPACE,
  STUDIO_COLORS,
  TYPO,
} from "@/constants/studio-theme";
import { FALLBACK_MODELS, fetchAvailableModels } from "@/lib/autojs/ai-models";
import {
  deleteAiService,
  getAiServiceIndex,
  normalizeAiBaseUrl,
  readAiServiceApiKey,
  saveAiServiceProfile,
  setDefaultAiService,
  type AiProviderKind,
  type AiServiceIndex,
  type AiServiceProfile,
} from "@/lib/autojs/ai-service-store";
import { testAiEndpointConnection } from "@/lib/autojs/openai-client";

const EMPTY_INDEX: AiServiceIndex = { profiles: [], defaultProfileId: null };

export type AiServiceSettingsProps = {
  onBack?: () => void;
  onClose?: () => void;
  onSaved?: (profile: AiServiceProfile) => void;
  onConfigChanged?: (index: AiServiceIndex) => void;
};

export default function AiServiceSettings({
  onBack,
  onClose,
  onSaved,
  onConfigChanged,
}: AiServiceSettingsProps) {
  const handleBack = onBack ?? onClose;
  const isWeb = Platform.OS === "web";

  const [index, setIndex] = useState<AiServiceIndex>(EMPTY_INDEX);
  const [selected, setSelected] = useState<AiServiceProfile | null>(null);
  const [name, setName] = useState("我的 AI 服务");
  const [provider, setProvider] = useState<AiProviderKind>("openai-compatible");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState(
    isWeb ? "网页预览不保存 API Key；请在 Android/iOS 原生应用中配置。" : "",
  );
  const [noticeTone, setNoticeTone] = useState<ToastTone>(
    isWeb ? "warn" : "info",
  );

  const mountedRef = useRef(true);

  const say = useCallback((text: string, tone: ToastTone = "info") => {
    if (!mountedRef.current) return;
    setNotice(text);
    setNoticeTone(tone);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (isWeb) {
      return () => {
        mountedRef.current = false;
      };
    }
    getAiServiceIndex()
      .then((saved) => {
        if (mountedRef.current) setIndex(saved);
      })
      .catch(() => {
        say(
          "系统安全存储不可用；为保护密钥，本页不会降级保存到普通存储。",
          "error",
        );
      });
    return () => {
      mountedRef.current = false;
    };
  }, [isWeb, say]);

  const newProfile = () => {
    setSelected(null);
    setName("我的 AI 服务");
    setProvider("openai-compatible");
    setBaseUrl("https://api.openai.com/v1");
    setModel("");
    setApiKey("");
    setShowKey(false);
    setClearKey(false);
    setModels([]);
    setConfirmDeleteId(null);
    say("", "info");
  };

  const editProfile = (profile: AiServiceProfile) => {
    setSelected(profile);
    setName(profile.name);
    setProvider(profile.provider);
    setBaseUrl(profile.baseUrl);
    setModel(profile.model);
    setApiKey("");
    setShowKey(false);
    setClearKey(false);
    setModels([]);
    setConfirmDeleteId(null);
    say("已保存的 Key 不会回显；留空表示保留原 Key。", "info");
  };

  const save = async () => {
    if (isWeb) {
      say("请在 Android/iOS 原生应用中保存 API Key。", "warn");
      return;
    }
    setSaving(true);
    say("", "info");
    try {
      const result = await saveAiServiceProfile({
        profile: selected ?? undefined,
        name,
        provider,
        baseUrl,
        model,
        apiKey,
        clearStoredKey: clearKey,
      });
      if (!mountedRef.current) return;
      setIndex(result.index);
      setSelected(result.profile);
      setApiKey("");
      setClearKey(false);
      say("已保存到本机安全存储。", "success");
      onSaved?.(result.profile);
      onConfigChanged?.(result.index);
    } catch (error) {
      say(
        error instanceof Error
          ? error.message
          : "保存失败，请检查配置和系统安全存储。",
        "error",
      );
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const test = async () => {
    if (isWeb) {
      say("网页预览不读取持久化密钥；请在原生应用中测试。", "warn");
      return;
    }
    setTesting(true);
    say("正在测试连接（超时 12 秒）…", "info");
    try {
      const key =
        apiKey.trim() ||
        (selected ? (await readAiServiceApiKey(selected.id)) ?? "" : "");
      await testAiEndpointConnection({
        baseUrl,
        provider,
        apiKey: key,
        timeoutMs: 12_000,
      });
      say("连接测试成功。", "success");
    } catch (error) {
      say(
        error instanceof Error
          ? error.message
          : "连接失败，请检查网络、Key 和服务商接口。",
        "error",
      );
    } finally {
      if (mountedRef.current) setTesting(false);
    }
  };

  const loadModels = async () => {
    if (isWeb) {
      say("网页预览不读取持久化密钥；请在原生应用中拉取模型。", "warn");
      return;
    }
    setLoadingModels(true);
    say("", "info");
    try {
      const base = normalizeAiBaseUrl(baseUrl, provider);
      const key =
        apiKey.trim() ||
        (selected ? (await readAiServiceApiKey(selected.id)) ?? "" : "");
      const result = await fetchAvailableModels({
        baseUrl: base,
        provider,
        apiKey: key,
      });
      if (!mountedRef.current) return;
      setModels(result.models);
      say(
        result.notice ?? `已读取 ${result.models.length} 个模型，点选即可应用。`,
        result.source === "fallback" ? "warn" : "success",
      );
    } catch (error) {
      if (!mountedRef.current) return;
      setModels(FALLBACK_MODELS);
      say(
        error instanceof Error ? error.message : "无法读取模型列表。",
        "error",
      );
    } finally {
      if (mountedRef.current) setLoadingModels(false);
    }
  };

  const makeDefault = async (id: string) => {
    try {
      const next = await setDefaultAiService(id);
      if (!mountedRef.current) return;
      setIndex(next);
      onConfigChanged?.(next);
      say("默认 AI 服务已更新。", "success");
    } catch {
      say("默认服务设置失败。", "error");
    }
  };

  const remove = async (profile: AiServiceProfile) => {
    try {
      const next = await deleteAiService(profile.id);
      if (!mountedRef.current) return;
      setIndex(next);
      setConfirmDeleteId(null);
      if (selected?.id === profile.id) newProfile();
      onConfigChanged?.(next);
      say(`已删除「${profile.name}」及其安全存储密钥。`, "info");
    } catch {
      say("删除失败，请稍后重试。", "error");
    }
  };

  const localProvider = provider === "local-openai-compatible";
  const busy = saving || testing;

  return (
    <View style={s.safe}>
      <View style={s.header}>
        {handleBack ? (
          <StudioButton
            icon="arrow-left"
            variant="ghost"
            size="sm"
            accessibilityLabel="返回"
            onPress={handleBack}
          />
        ) : null}
        <View style={s.headerText}>
          <AppText style={s.eyebrow}>DEVICE-ONLY SETTINGS</AppText>
          <AppText style={s.title}>AI 服务配置</AppText>
        </View>
        <StatusBadge label="安全存储" tone="accent" icon="lock" />
      </View>

      <KeyboardAwareScrollView
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.privacyHint}>
          <Feather name="shield" size={15} color={STUDIO_COLORS.accent} />
          <AppText style={s.privacyText}>
            API Key 仅保存在本机安全存储，请求直连你配置的服务，不会经过中转服务器。
          </AppText>
        </View>

        <StudioCard
          eyebrow="SAVED ON THIS DEVICE"
          title="已配置服务"
          right={
            <StudioButton
              label="新建"
              variant="primary"
              size="sm"
              icon="plus"
              onPress={newProfile}
            />
          }
        >
          {index.profiles.length === 0 ? (
            <AppText style={s.emptyText}>
              暂无已保存服务。在下方添加 OpenAI 兼容接口或局域网本地模型即可启用 AI 改写与助手。
            </AppText>
          ) : (
            index.profiles.map((profile) => {
              const isDefault = index.defaultProfileId === profile.id;
              const isEditing = selected?.id === profile.id;
              const confirmingDelete = confirmDeleteId === profile.id;
              return (
                <View
                  key={profile.id}
                  style={[
                    s.profileCard,
                    isEditing && s.profileCardActive,
                  ]}
                >
                  <Pressable
                    onPress={() => editProfile(profile)}
                    style={s.profileInfo}
                  >
                    <View style={s.profileTop}>
                      <AppText style={s.profileName} numberOfLines={1}>
                        {profile.name}
                      </AppText>
                      {isDefault ? (
                        <StatusBadge label="默认" tone="online" />
                      ) : null}
                    </View>
                    <AppText style={s.profileModel} numberOfLines={1}>
                      {profile.model}
                    </AppText>
                    <AppText style={s.profileUrl} numberOfLines={1}>
                      {profile.baseUrl}
                    </AppText>
                  </Pressable>

                  <View style={s.profileActions}>
                    {!isDefault && !confirmingDelete ? (
                      <StudioButton
                        label="设为默认"
                        variant="ghost"
                        size="sm"
                        onPress={() => void makeDefault(profile.id)}
                      />
                    ) : null}
                    {confirmingDelete ? (
                      <View style={s.confirmRow}>
                        <StudioButton
                          label="确认删除"
                          variant="danger"
                          size="sm"
                          onPress={() => void remove(profile)}
                        />
                        <StudioButton
                          label="取消"
                          variant="ghost"
                          size="sm"
                          onPress={() => setConfirmDeleteId(null)}
                        />
                      </View>
                    ) : (
                      <StudioButton
                        icon="trash-2"
                        variant="ghost"
                        size="sm"
                        accessibilityLabel={`删除 ${profile.name}`}
                        onPress={() => setConfirmDeleteId(profile.id)}
                      />
                    )}
                  </View>
                </View>
              );
            })
          )}
        </StudioCard>

        <StudioCard
          eyebrow={selected ? "EDIT CONFIGURATION" : "NEW CONFIGURATION"}
          title={selected ? `编辑：${selected.name}` : "添加 AI 服务"}
        >
          <View style={s.field}>
            <AppText style={s.label}>服务名称</AppText>
            <AppTextInput
              value={name}
              onChangeText={setName}
              placeholder="例如：DeepSeek / 本地 Ollama"
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.input}
            />
          </View>

          <View style={s.field}>
            <AppText style={s.label}>服务类型</AppText>
            <View style={s.segmentRow}>
              <Pressable
                onPress={() => setProvider("openai-compatible")}
                style={[s.segmentBtn, !localProvider && s.segmentBtnActive]}
              >
                <Feather
                  name="cloud"
                  size={14}
                  color={
                    !localProvider
                      ? STUDIO_COLORS.accent
                      : STUDIO_COLORS.textSecondary
                  }
                />
                <AppText
                  style={[
                    s.segmentText,
                    !localProvider && s.segmentTextActive,
                  ]}
                >
                  云端兼容接口
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => setProvider("local-openai-compatible")}
                style={[s.segmentBtn, localProvider && s.segmentBtnActive]}
              >
                <Feather
                  name="server"
                  size={14}
                  color={
                    localProvider
                      ? STUDIO_COLORS.accent
                      : STUDIO_COLORS.textSecondary
                  }
                />
                <AppText
                  style={[s.segmentText, localProvider && s.segmentTextActive]}
                >
                  本地 / 局域网
                </AppText>
              </Pressable>
            </View>
          </View>

          <View style={s.field}>
            <AppText style={s.label}>API 地址</AppText>
            <AppTextInput
              value={baseUrl}
              onChangeText={setBaseUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={
                localProvider
                  ? "http://192.168.1.20:11434/v1"
                  : "https://api.example.com/v1"
              }
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.input}
            />
            <AppText style={s.hint}>
              OpenAI 兼容基础地址（通常以 /v1 结尾）；远程接口要求 HTTPS。
            </AppText>
          </View>

          <Select
            label="模型名称"
            title="选择模型"
            value={model.trim() || undefined}
            options={Array.from(
              new Set([model.trim(), ...models].filter(Boolean)),
            ).map((item) => ({ value: item, label: item, mono: true }))}
            allowCustom
            mono
            loading={loadingModels}
            placeholder="点此选择或输入模型名，例如 gpt-4.1-mini"
            onOpen={() => void loadModels()}
            onChange={setModel}
          />

          <View style={s.field}>
            <AppText style={s.label}>
              API Key{localProvider ? "（可选）" : ""}
            </AppText>
            <View style={s.keyRow}>
              <AppTextInput
                value={apiKey}
                onChangeText={(value) => {
                  setApiKey(value);
                  if (value) setClearKey(false);
                }}
                secureTextEntry={!showKey}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                textContentType="none"
                placeholder={
                  selected ? "已保存；留空表示不变" : "粘贴你的 API Key"
                }
                placeholderTextColor={STUDIO_COLORS.textMuted}
                style={[s.input, { flex: 1 }]}
              />
              <StudioButton
                icon={showKey ? "eye-off" : "eye"}
                variant="ghost"
                size="md"
                accessibilityLabel={showKey ? "隐藏 API Key" : "显示 API Key"}
                onPress={() => setShowKey((prev) => !prev)}
              />
            </View>
          </View>

          {selected ? (
            <View style={s.switchRow}>
              <AppText style={s.switchLabel}>清除已保存的 Key</AppText>
              <Switch
                value={clearKey}
                onValueChange={setClearKey}
                trackColor={{
                  false: STUDIO_COLORS.surfaceHover,
                  true: STUDIO_COLORS.borderAccent,
                }}
                thumbColor={
                  clearKey ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted
                }
              />
            </View>
          ) : null}

          <View style={s.buttonRow}>
            <StudioButton
              label="测试连接"
              variant="secondary"
              size="md"
              icon="wifi"
              loading={testing}
              disabled={busy}
              onPress={() => void test()}
              style={{ flex: 1 }}
            />
            <StudioButton
              label="保存到本机"
              variant="primary"
              size="md"
              icon="save"
              loading={saving}
              disabled={busy || isWeb}
              onPress={() => void save()}
              style={{ flex: 1.3 }}
            />
          </View>

          {notice ? (
            <ToastBanner
              message={notice}
              tone={noticeTone}
              onDismiss={() => setNotice("")}
            />
          ) : null}
        </StudioCard>
      </KeyboardAwareScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: STUDIO_COLORS.bg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    borderBottomWidth: 1,
    borderBottomColor: STUDIO_COLORS.border,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    ...TYPO.eyebrow,
    color: STUDIO_COLORS.cyan,
  },
  title: {
    ...TYPO.pageTitle,
    color: STUDIO_COLORS.text,
  },
  content: {
    padding: SPACE.lg,
    paddingBottom: SPACE.xxl,
    gap: SPACE.md,
  },
  privacyHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
  },
  privacyText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    flex: 1,
  },
  emptyText: {
    ...TYPO.body,
    color: STUDIO_COLORS.textSecondary,
  },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  profileCardActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  profileTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  profileName: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
    flexShrink: 1,
  },
  profileModel: {
    ...TYPO.code,
    color: STUDIO_COLORS.accent,
  },
  profileUrl: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  profileActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
    flexShrink: 0,
  },
  confirmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
  },
  field: {
    gap: 6,
  },
  label: {
    ...TYPO.label,
    color: STUDIO_COLORS.text,
  },
  hint: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textMuted,
  },
  input: {
    minHeight: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  segmentRow: {
    flexDirection: "row",
    gap: SPACE.sm,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.md,
  },
  segmentBtnActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  segmentText: {
    ...TYPO.buttonSm,
    color: STUDIO_COLORS.textSecondary,
  },
  segmentTextActive: {
    color: STUDIO_COLORS.accent,
  },
  keyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
    paddingVertical: 4,
  },
  switchLabel: {
    ...TYPO.body,
    color: STUDIO_COLORS.textSecondary,
  },
  buttonRow: {
    flexDirection: "row",
    gap: SPACE.sm,
    marginTop: SPACE.xs,
  },
});
