import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  os: "android" as "android" | "ios" | "web",
  store: new Map<string, string>(),
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return state.os;
    },
  },
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => state.store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    state.store.set(key, value);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    state.store.delete(key);
  }),
}));

import {
  deleteAiService,
  getAiServiceCredentials,
  getAiServiceIndex,
  getDefaultAiServiceCredentials,
  readAiServiceApiKey,
  saveAiServiceProfile,
  setDefaultAiService,
  subscribeAiServiceIndex,
  updateAiServiceModel,
} from "../lib/autojs/ai-service-store";

beforeEach(() => {
  state.os = "android";
  state.store.clear();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("AI service SecureStore persistence", () => {
  it("refuses to read or persist secrets on web platform", async () => {
    state.os = "web";
    await expect(getAiServiceIndex()).rejects.toThrow(/网页环境不持久化/);
    await expect(
      saveAiServiceProfile({
        name: "Web",
        provider: "openai-compatible",
        baseUrl: "https://api.example.com/v1",
        model: "gpt-4o-mini",
        apiKey: "sk-test",
      }),
    ).rejects.toThrow(/网页环境不持久化/);
  });

  it("saves, updates, notifies subscribers, switches defaults, and clears keys on delete", async () => {
    const notifications: number[] = [];
    const unsubscribe = subscribeAiServiceIndex((idx) => {
      notifications.push(idx.profiles.length);
    });

    const first = await saveAiServiceProfile({
      name: "Cloud OpenAI",
      provider: "openai-compatible",
      baseUrl: "https://api.example.com/v1/",
      model: "gpt-4o-mini",
      apiKey: "sk-first",
    });
    expect(first.index.defaultProfileId).toBe(first.profile.id);
    expect(first.profile.baseUrl).toBe("https://api.example.com/v1");
    expect(await readAiServiceApiKey(first.profile.id)).toBe("sk-first");

    // Editing without supplying a new key preserves the existing secret
    const edited = await saveAiServiceProfile({
      profile: first.profile,
      name: "Cloud Renamed",
      provider: "openai-compatible",
      baseUrl: "https://api.example.com/v1",
      model: "gpt-4.1-mini",
    });
    expect(edited.profile.name).toBe("Cloud Renamed");
    expect(await readAiServiceApiKey(first.profile.id)).toBe("sk-first");

    // Local provider allows empty API key
    const local = await saveAiServiceProfile({
      name: "Ollama",
      provider: "local-openai-compatible",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "qwen2.5",
    });
    expect(local.index.profiles).toHaveLength(2);

    await setDefaultAiService(local.profile.id);
    await updateAiServiceModel(local.profile.id, "qwen3");

    const defaultCreds = await getDefaultAiServiceCredentials();
    expect(defaultCreds?.profile.id).toBe(local.profile.id);
    expect(defaultCreds?.profile.model).toBe("qwen3");
    expect(defaultCreds?.apiKey).toBe("");

    // Deleting the default falls back to the remaining profile and deletes its secret
    const afterDelete = await deleteAiService(local.profile.id);
    expect(afterDelete.defaultProfileId).toBe(first.profile.id);
    expect(await getAiServiceCredentials(local.profile.id)).toBeNull();

    await deleteAiService(first.profile.id);
    expect(await readAiServiceApiKey(first.profile.id)).toBeNull();
    expect(notifications.length).toBeGreaterThanOrEqual(5);
    unsubscribe();
  });

  it("requires an API key for cloud openai-compatible services", async () => {
    await expect(
      saveAiServiceProfile({
        name: "No Key Cloud",
        provider: "openai-compatible",
        baseUrl: "https://api.example.com/v1",
        model: "gpt-4o",
      }),
    ).rejects.toThrow(/需要 API Key/);
  });
});
