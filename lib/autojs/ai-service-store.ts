import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

export type AiProviderKind = "openai-compatible" | "local-openai-compatible";

export type AiServiceProfile = {
  id: string;
  name: string;
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
};

export type AiServiceIndex = {
  profiles: AiServiceProfile[];
  defaultProfileId: string | null;
};

export type AiServiceCredentials = {
  profile: AiServiceProfile;
  apiKey: string;
};

const INDEX_KEY = "autojsstudio.ai-services.index.v1";
const SECRET_PREFIX = "autojsstudio.ai-services.key.";
const EMPTY_INDEX: AiServiceIndex = { profiles: [], defaultProfileId: null };

function requireNativeSecureStore() {
  if (Platform.OS === "web") {
    throw new Error("网页环境不持久化 API Key；请在 Android/iOS 原生应用中配置。");
  }
}

function trimBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "");
}

function isPrivateOrLoopbackHost(host: string) {
  const normalized = host.toLowerCase();
  if (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "10.0.2.2" ||
    normalized.endsWith(".local")
  ) {
    return true;
  }
  if (/^10\./.test(normalized) || /^192\.168\./.test(normalized)) return true;
  const match = normalized.match(/^172\.(\d+)\./);
  if (match) {
    const secondOctet = Number(match[1]);
    return secondOctet >= 16 && secondOctet <= 31;
  }
  return false;
}

export function normalizeAiBaseUrl(raw: string, provider: AiProviderKind) {
  const value = trimBaseUrl(raw);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("请输入完整的 API 地址，例如 https://api.example.com/v1。");
  }

  const isAllowedLocalHttp =
    provider === "local-openai-compatible" &&
    parsed.protocol === "http:" &&
    isPrivateOrLoopbackHost(parsed.hostname);
  if (parsed.protocol !== "https:" && !isAllowedLocalHttp) {
    throw new Error("远程 API 必须使用 HTTPS；仅本地或局域网服务允许 HTTP。");
  }
  if (parsed.username || parsed.password) {
    throw new Error("API 地址中不要包含账号或密码。");
  }
  return value;
}

function apiKeyStorageKey(profileId: string) {
  return `${SECRET_PREFIX}${profileId}`;
}

function newProfileId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

async function readIndexUnsafe(): Promise<AiServiceIndex> {
  const raw = await SecureStore.getItemAsync(INDEX_KEY);
  if (!raw) return EMPTY_INDEX;
  try {
    const parsed = JSON.parse(raw) as Partial<AiServiceIndex>;
    const profiles = Array.isArray(parsed.profiles) ? parsed.profiles : [];
    const defaultProfileId =
      typeof parsed.defaultProfileId === "string" &&
      profiles.some((profile) => profile?.id === parsed.defaultProfileId)
        ? parsed.defaultProfileId
        : profiles[0]?.id ?? null;
    return { profiles, defaultProfileId };
  } catch {
    return EMPTY_INDEX;
  }
}

async function writeIndex(index: AiServiceIndex) {
  await SecureStore.setItemAsync(INDEX_KEY, JSON.stringify(index));
}

export async function getAiServiceIndex(): Promise<AiServiceIndex> {
  requireNativeSecureStore();
  return readIndexUnsafe();
}

export async function readAiServiceApiKey(profileId: string): Promise<string | null> {
  requireNativeSecureStore();
  return SecureStore.getItemAsync(apiKeyStorageKey(profileId));
}

export async function getDefaultAiServiceCredentials(): Promise<AiServiceCredentials | null> {
  requireNativeSecureStore();
  const index = await readIndexUnsafe();
  const profile = index.profiles.find((item) => item.id === index.defaultProfileId);
  if (!profile) return null;
  const apiKey = (await SecureStore.getItemAsync(apiKeyStorageKey(profile.id))) ?? "";
  if (profile.provider === "openai-compatible" && !apiKey) {
    throw new Error("默认 AI 服务没有可用的 API Key，请在 AI 设置中更新配置。");
  }
  return { profile, apiKey };
}

export async function saveAiServiceProfile(input: {
  profile?: Partial<AiServiceProfile>;
  name: string;
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
  apiKey?: string;
  clearStoredKey?: boolean;
}): Promise<{ index: AiServiceIndex; profile: AiServiceProfile }> {
  requireNativeSecureStore();
  const name = input.name.trim();
  const model = input.model.trim();
  if (!name) throw new Error("请为这个服务填写名称。");
  if (!model) throw new Error("请填写模型名称。");
  const baseUrl = normalizeAiBaseUrl(input.baseUrl, input.provider);

  const index = await readIndexUnsafe();
  const existingId = input.profile?.id;
  const id = existingId ?? newProfileId();
  const existingProfile = index.profiles.find((item) => item.id === id);
  if (existingId && !existingProfile) throw new Error("找不到要编辑的本机 AI 服务配置。");

  const newKey = input.apiKey?.trim() ?? "";
  const oldKey = existingProfile
    ? (await SecureStore.getItemAsync(apiKeyStorageKey(id))) ?? ""
    : "";
  const resultingKey = input.clearStoredKey ? newKey : newKey || oldKey;
  if (input.provider === "openai-compatible" && !resultingKey) {
    throw new Error("云端兼容服务需要 API Key；本地/局域网服务可不填写。");
  }

  const profile: AiServiceProfile = {
    id,
    name,
    provider: input.provider,
    baseUrl,
    model,
  };

  if (newKey) {
    await SecureStore.setItemAsync(apiKeyStorageKey(id), newKey);
  } else if (input.clearStoredKey) {
    await SecureStore.deleteItemAsync(apiKeyStorageKey(id));
  }

  const profiles = existingProfile
    ? index.profiles.map((item) => (item.id === id ? profile : item))
    : [...index.profiles, profile];
  const next: AiServiceIndex = {
    profiles,
    defaultProfileId: index.defaultProfileId ?? id,
  };
  await writeIndex(next);
  return { index: next, profile };
}

export async function setDefaultAiService(profileId: string): Promise<AiServiceIndex> {
  requireNativeSecureStore();
  const index = await readIndexUnsafe();
  if (!index.profiles.some((profile) => profile.id === profileId)) {
    throw new Error("找不到要设为默认的 AI 服务。");
  }
  const next = { ...index, defaultProfileId: profileId };
  await writeIndex(next);
  return next;
}

export async function deleteAiService(profileId: string): Promise<AiServiceIndex> {
  requireNativeSecureStore();
  const index = await readIndexUnsafe();
  const profiles = index.profiles.filter((profile) => profile.id !== profileId);
  if (profiles.length === index.profiles.length) return index;

  await SecureStore.deleteItemAsync(apiKeyStorageKey(profileId));
  const next: AiServiceIndex = {
    profiles,
    defaultProfileId:
      index.defaultProfileId === profileId
        ? profiles[0]?.id ?? null
        : index.defaultProfileId,
  };
  await writeIndex(next);
  return next;
}
