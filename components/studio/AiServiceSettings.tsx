import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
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
import { FALLBACK_MODELS, fetchAvailableModels } from "@/lib/autojs/ai-models";

const C = {
  bg: "#09100E", panel: "#111B18", panel2: "#17231F", line: "#263630",
  lime: "#C6F36A", text: "#F2F5EF", muted: "#96A69D", cyan: "#79D6C8",
  red: "#FF8379", orange: "#F3B66D",
};
const EMPTY_INDEX: AiServiceIndex = { profiles: [], defaultProfileId: null };

type Props = { onBack?: () => void; onSaved?: (profile: AiServiceProfile) => void };

export default function AiServiceSettings({ onBack, onSaved }: Props) {
  const [index, setIndex] = useState(EMPTY_INDEX);
  const [selected, setSelected] = useState<AiServiceProfile | null>(null);
  const [name, setName] = useState("我的 AI 服务");
  const [provider, setProvider] = useState<AiProviderKind>("openai-compatible");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const isWeb = Platform.OS === "web";
  const [notice, setNotice] = useState(
    isWeb ? "网页预览不保存 API Key；请在 Android/iOS 原生应用中配置。" : "",
  );
  const [isError, setIsError] = useState(isWeb);

  const say = useCallback((text: string, error = false) => {
    setNotice(text);
    setIsError(error);
  }, []);

  useEffect(() => {
    if (isWeb) return;
    let mounted = true;
    getAiServiceIndex().then((saved) => { if (mounted) setIndex(saved); })
      .catch(() => { if (mounted) say("系统安全存储不可用；为保护密钥，本页不会降级保存到普通存储。", true); });
    return () => { mounted = false; };
  }, [isWeb, say]);

  const newProfile = () => {
    setSelected(null); setName("我的 AI 服务"); setProvider("openai-compatible");
    setBaseUrl("https://api.openai.com/v1"); setModel(""); setApiKey("");
    setShowKey(false); setClearKey(false); setModels([]); setModelsOpen(false); say("");
  };

  const editProfile = (profile: AiServiceProfile) => {
    setSelected(profile); setName(profile.name); setProvider(profile.provider);
    setBaseUrl(profile.baseUrl); setModel(profile.model); setApiKey("");
    setShowKey(false); setClearKey(false); setModels([]); setModelsOpen(false);
    say("已保存的 Key 不会回显；留空表示保留原 Key。", false);
  };

  const save = async () => {
    if (Platform.OS === "web") return say("请在 Android/iOS 原生应用中保存 API Key。", true);
    setBusy(true); say("");
    try {
      const result = await saveAiServiceProfile({
        profile: selected ?? undefined, name, provider, baseUrl, model,
        apiKey, clearStoredKey: clearKey,
      });
      setIndex(result.index); setSelected(result.profile); setApiKey(""); setClearKey(false);
      say("已保存到此设备。", false);
      onSaved?.(result.profile);
    } catch (error) {
      say(error instanceof Error ? error.message : "保存失败，请检查配置和系统安全存储。", true);
    } finally { setBusy(false); }
  };

  const test = async () => {
    if (Platform.OS === "web") return say("网页预览不读取持久化密钥；请在原生应用中测试。", true);
    let url: string;
    try {
      url = normalizeAiBaseUrl(baseUrl, provider);
    } catch (error) { return say(error instanceof Error ? error.message : "API 地址无效。", true); }

    setBusy(true); say("正在测试连接…", false);
    try {
      const key = apiKey.trim() || (selected ? (await readAiServiceApiKey(selected.id)) ?? "" : "");
      const response = await fetch(`${url}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
      if (!response.ok) throw new Error(`服务返回 HTTP ${response.status}；请核对地址、Key 和接口兼容性。`);
      say("连接成功。", false);
    } catch (error) {
      say(error instanceof Error ? error.message : "连接失败，请检查网络、Key 和服务商接口。", true);
    } finally { setBusy(false); }
  };

  const loadModels = async () => {
    if (Platform.OS === "web") return say("网页预览不读取持久化密钥；请在原生应用中拉取模型。", true);
    setLoadingModels(true); say("");
    try {
      const base = normalizeAiBaseUrl(baseUrl, provider);
      const key = apiKey.trim() || (selected ? (await readAiServiceApiKey(selected.id)) ?? "" : "");
      const result = await fetchAvailableModels({ baseUrl: base, provider, apiKey: key });
      setModels(result.models);
      setModelsOpen(true);
      say(
        result.notice ?? `已读取 ${result.models.length} 个模型，点击即可选用。`,
        result.source === "fallback",
      );
    } catch (error) {
      setModels(FALLBACK_MODELS);
      setModelsOpen(true);
      say(error instanceof Error ? error.message : "无法读取模型列表。", true);
    } finally { setLoadingModels(false); }
  };

  const makeDefault = async (id: string) => {
    try { setIndex(await setDefaultAiService(id)); say("默认 AI 服务已更新。", false); }
    catch { say("默认服务设置失败。", true); }
  };

  const remove = async (profile: AiServiceProfile) => {
    try {
      setIndex(await deleteAiService(profile.id));
      if (selected?.id === profile.id) newProfile();
      say(`已删除“${profile.name}”及其保存的 Key。`, false);
    } catch { say("删除失败，请稍后重试。", true); }
  };

  const localProvider = provider === "local-openai-compatible";
  return (
    <View style={s.safe}>
      <View style={s.header}>
        {onBack ? <TouchableOpacity onPress={onBack} accessibilityRole="button"><Text style={s.back}>‹</Text></TouchableOpacity> : null}
        <View style={{ flex: 1 }}><Text style={s.kicker}>DEVICE-ONLY SETTINGS</Text><Text style={s.title}>AI 服务</Text></View>
        <View style={s.badge}><Text style={s.badgeText}>本机配置</Text></View>
      </View>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.privacy}>
          <Text style={s.privacyTitle}>API Key 只保存在本机安全存储</Text>
          <Text style={s.body}>提示词与当前草稿由设备直连你填写的服务；云端服务可能计费，本地模型不会离开局域网。</Text>
        </View>

        <View style={s.rowBetween}>
          <View><Text style={s.kicker}>SAVED ON THIS DEVICE</Text><Text style={s.sectionTitle}>已配置服务</Text></View>
          <TouchableOpacity onPress={newProfile} style={s.add}><Text style={s.addText}>＋ 添加</Text></TouchableOpacity>
        </View>
        {index.profiles.length === 0 ? <View style={s.card}><Text style={s.profileName}>还没有 AI 服务</Text><Text style={s.body}>添加 OpenAI 兼容接口或本地模型。未配置时，编辑和静态诊断仍可使用。</Text></View> : index.profiles.map((profile) => (
          <View key={profile.id} style={s.profileCard}>
            <TouchableOpacity onPress={() => editProfile(profile)} style={{ flex: 1 }}>
              <View style={s.rowBetween}><Text style={s.profileName}>{profile.name}</Text>{index.defaultProfileId === profile.id ? <Text style={s.defaultTag}>默认</Text> : null}</View>
              <Text style={s.meta}>{profile.model}</Text><Text numberOfLines={1} style={s.url}>{profile.baseUrl}</Text>
            </TouchableOpacity>
            <View style={s.actions}>{index.defaultProfileId !== profile.id ? <TouchableOpacity onPress={() => void makeDefault(profile.id)}><Text style={s.link}>设为默认</Text></TouchableOpacity> : null}<TouchableOpacity onPress={() => void remove(profile)}><Text style={s.delete}>删除</Text></TouchableOpacity></View>
          </View>
        ))}

        <View style={s.card}>
          <Text style={s.kicker}>{selected ? "EDIT CONFIGURATION" : "NEW CONFIGURATION"}</Text><Text style={s.sectionTitle}>{selected ? "编辑服务" : "添加 AI 服务"}</Text>
          <Text style={s.label}>服务名称</Text><TextInput value={name} onChangeText={setName} placeholder="例如：个人 AI" placeholderTextColor="#65766E" style={s.input} />
          <Text style={s.label}>服务类型</Text><View style={s.choiceRow}>
            <TouchableOpacity onPress={() => setProvider("openai-compatible")} style={[s.choice, !localProvider && s.choiceActive]}><Text style={[s.choiceText, !localProvider && s.choiceTextActive]}>云端兼容接口</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => setProvider("local-openai-compatible")} style={[s.choice, localProvider && s.choiceActive]}><Text style={[s.choiceText, localProvider && s.choiceTextActive]}>本地 / 局域网</Text></TouchableOpacity>
          </View>
          <Text style={s.label}>API 地址</Text><TextInput value={baseUrl} onChangeText={setBaseUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder={localProvider ? "http://192.168.1.20:11434/v1" : "https://api.example.com/v1"} placeholderTextColor="#65766E" style={s.input} />
          <Text style={s.hint}>OpenAI 兼容基础地址，通常以 /v1 结尾。</Text>

          <View style={s.rowBetween}>
            <Text style={s.label}>模型名称</Text>
            <TouchableOpacity onPress={() => void loadModels()} disabled={loadingModels} style={s.modelButton}>
              {loadingModels ? <ActivityIndicator color={C.lime} size="small" /> : <Text style={s.modelButtonText}>{modelsOpen ? "刷新列表" : "从服务选择模型"}</Text>}
            </TouchableOpacity>
          </View>
          <TextInput value={model} onChangeText={setModel} autoCapitalize="none" autoCorrect={false} placeholder="例如：gpt-4o / zcode/GLM-5.4" placeholderTextColor="#65766E" style={s.input} />
          {modelsOpen ? (
            <View style={s.modelBox}>
              <Text style={s.hint}>点击选用；也可直接在上方输入自定义模型名。</Text>
              <View style={s.modelChips}>
                {models.map((item) => (
                  <TouchableOpacity key={item} onPress={() => setModel(item)} style={[s.modelChip, model === item && s.modelChipActive]}>
                    <Text style={[s.modelChipText, model === item && s.modelChipTextActive]} numberOfLines={1}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}

          <Text style={s.label}>API Key {localProvider ? "（可选）" : ""}</Text><View style={s.keyRow}>
            <TextInput value={apiKey} onChangeText={(value) => { setApiKey(value); if (value) setClearKey(false); }} secureTextEntry={!showKey} autoCapitalize="none" autoCorrect={false} autoComplete="off" textContentType="none" placeholder={selected ? "已保存；留空表示不变" : "粘贴你的 API Key"} placeholderTextColor="#65766E" style={[s.input, { flex: 1 }]} />
            <TouchableOpacity onPress={() => setShowKey((value) => !value)}><Text style={s.link}>{showKey ? "隐藏" : "显示"}</Text></TouchableOpacity>
          </View>
          {selected ? <View style={s.rowBetween}><Text style={s.body}>清除已保存的 Key</Text><Switch value={clearKey} onValueChange={setClearKey} trackColor={{ true: C.lime }} thumbColor={C.text} /></View> : null}
          <View style={s.buttons}>
            <TouchableOpacity disabled={busy} onPress={() => void test()} style={s.secondary}>{busy ? <ActivityIndicator color={C.lime} /> : <Text style={s.secondaryText}>测试连接</Text>}</TouchableOpacity>
            <TouchableOpacity disabled={busy || Platform.OS === "web"} onPress={() => void save()} style={[s.primary, (busy || Platform.OS === "web") && { opacity: 0.45 }]}>{busy ? <ActivityIndicator color={C.bg} /> : <Text style={s.primaryText}>保存到此设备</Text>}</TouchableOpacity>
          </View>
          {notice ? <View style={[s.notice, isError && s.noticeError]}><Text style={[s.noticeText, isError && { color: C.red }]}>{notice}</Text></View> : null}
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.line },
  back: { color: C.text, fontSize: 34 },
  kicker: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1.3, marginBottom: 5 },
  title: { color: C.text, fontSize: 21, fontWeight: "800" },
  badge: { borderColor: C.lime + "66", borderWidth: 1, borderRadius: 18, paddingHorizontal: 9, paddingVertical: 5 },
  badgeText: { color: C.lime, fontSize: 10, fontWeight: "700" },
  content: { padding: 16, paddingBottom: 30, gap: 13 },
  privacy: { backgroundColor: C.panel2, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 14, gap: 7 },
  privacyTitle: { color: C.lime, fontWeight: "800", fontSize: 14 },
  body: { color: C.muted, fontSize: 11, lineHeight: 18 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  sectionTitle: { color: C.text, fontSize: 16, fontWeight: "700", marginBottom: 7 },
  add: { backgroundColor: C.lime, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8 },
  addText: { color: C.bg, fontSize: 11, fontWeight: "800" },
  card: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 14 },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 13 },
  profileName: { color: C.text, fontSize: 12, fontWeight: "700", flexShrink: 1 },
  defaultTag: { color: C.lime, borderColor: C.lime + "66", borderWidth: 1, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2, fontSize: 9 },
  meta: { color: C.muted, fontSize: 10, marginTop: 6 },
  url: { color: "#718178", fontSize: 9, marginTop: 4 },
  actions: { alignItems: "flex-end", gap: 10 },
  link: { color: C.lime, fontSize: 10, fontWeight: "700" },
  delete: { color: C.red, fontSize: 10, fontWeight: "700" },
  label: { color: C.text, fontSize: 11, fontWeight: "700", marginTop: 12, marginBottom: 6 },
  input: { minHeight: 42, borderRadius: 10, borderColor: C.line, borderWidth: 1, backgroundColor: C.bg, paddingHorizontal: 11, color: C.text, fontSize: 12 },
  choiceRow: { flexDirection: "row", gap: 8 },
  choice: { flex: 1, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, paddingVertical: 10, alignItems: "center" },
  choiceActive: { borderColor: C.lime + "99", backgroundColor: C.lime + "12" },
  choiceText: { color: C.muted, fontSize: 10, fontWeight: "600" },
  choiceTextActive: { color: C.lime },
  hint: { color: "#77877F", fontSize: 9, lineHeight: 14, marginTop: 5 },
  keyRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  modelButton: { borderWidth: 1, borderColor: C.lime + "66", borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5 },
  modelButtonText: { color: C.lime, fontSize: 9, fontWeight: "700" },
  modelBox: { marginTop: 8, backgroundColor: C.panel2, borderColor: C.line, borderWidth: 1, borderRadius: 10, padding: 9, gap: 7 },
  modelChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  modelChip: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, maxWidth: "100%" },
  modelChipActive: { borderColor: C.lime + "99", backgroundColor: C.lime + "16" },
  modelChipText: { color: C.muted, fontSize: 9, fontFamily: "monospace" },
  modelChipTextActive: { color: C.lime, fontWeight: "700" },
  buttons: { flexDirection: "row", gap: 9, marginTop: 14 },
  secondary: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: C.lime + "88" },
  secondaryText: { color: C.lime, fontSize: 11, fontWeight: "800" },
  primary: { flex: 1.3, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: C.lime },
  primaryText: { color: C.bg, fontSize: 11, fontWeight: "800" },
  notice: { backgroundColor: C.panel2, borderColor: C.line, borderWidth: 1, borderRadius: 9, padding: 10, marginTop: 10 },
  noticeError: { borderColor: C.red + "77" },
  noticeText: { color: C.lime, fontSize: 10, lineHeight: 15 },
});
