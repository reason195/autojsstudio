import { normalizeAiBaseUrl } from "./ai-url";
import type { AiProviderKind } from "./ai-types";

export type ModelListResult = {
  models: string[];
  source: "remote" | "fallback";
  notice?: string;
};

/**
 * Common OpenAI-compatible model ids used when /models is unavailable.
 * They are only suggestions; the user can always type a custom id.
 */
export const FALLBACK_MODELS = [
  "gpt-4o",
  "gpt-4o-mini",
  "gpt-4.1",
  "gpt-4.1-mini",
  "o3-mini",
  "claude-3-5-sonnet",
  "gemini-2.0-flash",
  "deepseek-chat",
  "deepseek-reasoner",
  "qwen-plus",
  "qwen-max",
  "glm-4-plus",
  "llama-3.3-70b-instruct",
];

function parseModelIds(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, unknown>;
  const rawList = Array.isArray(root.data)
    ? root.data
    : Array.isArray(root.models)
      ? root.models
      : Array.isArray(root.result)
        ? root.result
        : [];
  const ids: string[] = [];
  for (const item of rawList) {
    if (typeof item === "string" && item.trim()) {
      ids.push(item.trim());
      continue;
    }
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const id = record.id ?? record.name ?? record.model;
      if (typeof id === "string" && id.trim()) ids.push(id.trim());
    }
  }
  return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
}

/** Fetch the model ids exposed by an OpenAI-compatible endpoint. */
export async function fetchAvailableModels(input: {
  baseUrl: string;
  provider: AiProviderKind;
  apiKey?: string;
  timeoutMs?: number;
}): Promise<ModelListResult> {
  const baseUrl = normalizeAiBaseUrl(input.baseUrl, input.provider);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 12_000);
  try {
    const response = await fetch(`${baseUrl}/models`, {
      headers: input.apiKey ? { Authorization: `Bearer ${input.apiKey}` } : {},
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        models: FALLBACK_MODELS,
        source: "fallback",
        notice: `服务返回 HTTP ${response.status}，已显示常见模型列表，可直接手动输入模型名。`,
      };
    }
    const payload: unknown = await response.json();
    const models = parseModelIds(payload);
    if (!models.length) {
      return {
        models: FALLBACK_MODELS,
        source: "fallback",
        notice: "服务没有返回模型列表，已显示常见模型，可直接手动输入。",
      };
    }
    return { models, source: "remote" };
  } catch (error) {
    return {
      models: FALLBACK_MODELS,
      source: "fallback",
      notice: `无法读取模型列表（${error instanceof Error ? error.message : "网络错误"}），已显示常见模型。`,
    };
  } finally {
    clearTimeout(timer);
  }
}
