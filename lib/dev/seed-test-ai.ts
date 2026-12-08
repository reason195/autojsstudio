import { Platform } from "react-native";
import {
  getAiServiceIndex,
  saveAiServiceProfile,
  setDefaultAiService,
  type AiServiceProfile,
} from "@/lib/autojs/ai-service-store";
import { getTestProviders } from "./test-providers";

let seedingPromise: Promise<AiServiceProfile[]> | null = null;

/**
 * Seeds the local SecureStore list from lib/dev/test-providers.local.json.
 * Never runs on web and never overwrites an existing user configuration.
 */
export function seedTestAiProviders(): Promise<AiServiceProfile[]> {
  if (Platform.OS === "web") return Promise.resolve([]);
  if (seedingPromise) return seedingPromise;

  seedingPromise = (async () => {
    const config = getTestProviders();
    if (!config?.ai.length) return [];

    const current = await getAiServiceIndex();
    if (current.profiles.length > 0) return current.profiles;

    const created: AiServiceProfile[] = [];
    for (const item of config.ai) {
      try {
        const result = await saveAiServiceProfile({
          name: item.name,
          provider: item.provider,
          baseUrl: item.baseUrl,
          model: item.model,
          apiKey: item.apiKey,
        });
        created.push(result.profile);
      } catch (error) {
        console.warn(
          `Test AI provider "${item.name}" could not be seeded:`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }

    const preferred = config.ai.find((item) => item.default) ?? config.ai[0];
    const defaultProfile = created.find((profile) => profile.name === preferred?.name);
    if (defaultProfile) {
      try {
        await setDefaultAiService(defaultProfile.id);
      } catch {
        // Keep the first profile as the fallback default.
      }
    }
    return created;
  })();

  return seedingPromise;
}
