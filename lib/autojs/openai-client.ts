import { isRecord } from "../shared/guards";
import type { AiProviderKind } from "./ai-types";
import { normalizeAiBaseUrl } from "./ai-url";

export type OpenAiEndpointConfig = {
  baseUrl: string;
  provider: AiProviderKind;
  apiKey?: string;
  timeoutMs?: number;
};

export type OpenAiChatRequest = OpenAiEndpointConfig & {
  body: Record<string, unknown>;
  signal?: AbortSignal;
  draftUnchanged?: boolean;
};

export function buildAiHeaders(
  apiKey?: string,
  contentTypeJson = true,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (contentTypeJson) headers["Content-Type"] = "application/json";
  const trimmed = apiKey?.trim();
  if (trimmed) headers.Authorization = `Bearer ${trimmed}`;
  return headers;
}

/**
 * Extracts plain text from either a chat completion response object
 * (`choices[0].message.content`) or a message `content` field directly.
 */
export function extractTextContent(value: unknown): string {
  const content =
    isRecord(value) && Array.isArray(value.choices)
      ? (value.choices[0] as { message?: { content?: unknown } } | undefined)
          ?.message?.content
      : value;

  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (isRecord(part) && typeof part.text === "string") return part.text;
        return "";
      })
      .filter(Boolean)
      .join("\n")
      .trim();
  }
  return "";
}

export function mapAiHttpError(
  status: number,
  options?: { draftUnchanged?: boolean },
): string {
  const suffix = options?.draftUnchanged ? "，当前草稿未更改。" : "。";
  if (status === 401 || status === 403) {
    return "AI 服务拒绝了 API Key 或没有调用权限，请检查本机配置。";
  }
  if (status === 404) {
    return "AI 接口未找到；请确认基础地址是 OpenAI 兼容的 /v1 地址。";
  }
  if (status === 413) {
    return "AI 请求过大；可能是上下文或工具定义超出服务限制。";
  }
  if (status === 429) {
    return "AI 服务请求过于频繁或额度不足，请检查服务商账户。";
  }
  if (status >= 500) {
    return `AI 服务暂时不可用（HTTP ${status}）${suffix}`;
  }
  return `AI 服务请求失败（HTTP ${status}）${suffix}`;
}

export class AiTimeoutError extends Error {
  constructor(timeoutMs: number, draftUnchanged = false) {
    const seconds = Math.max(1, Math.round(timeoutMs / 1000));
    super(
      draftUnchanged
        ? `AI 请求超时（${seconds} 秒），当前草稿未更改。请检查网络后重试。`
        : `AI 请求超时（${seconds} 秒）。`,
    );
    this.name = "AiTimeoutError";
  }
}

export async function postOpenAiChatCompletion(
  input: OpenAiChatRequest,
): Promise<Record<string, unknown>> {
  const timeoutMs = input.timeoutMs ?? 45_000;
  const baseUrl = normalizeAiBaseUrl(input.baseUrl, input.provider);
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  let timedOut = false;

  if (input.signal) {
    if (input.signal.aborted) {
      controller.abort();
    } else {
      input.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: buildAiHeaders(input.apiKey, true),
      body: JSON.stringify(input.body),
    });

    if (!response.ok) {
      throw new Error(
        mapAiHttpError(response.status, {
          draftUnchanged: input.draftUnchanged,
        }),
      );
    }

    const payload: unknown = await response.json();
    if (!isRecord(payload)) {
      throw new Error("AI 服务返回了无法解析的响应。");
    }
    if (isRecord(payload.error) && typeof payload.error.message === "string") {
      throw new Error(`AI 服务错误：${payload.error.message}`);
    }
    return payload;
  } catch (error) {
    if (timedOut) {
      throw new AiTimeoutError(timeoutMs, Boolean(input.draftUnchanged));
    }
    throw error;
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", onExternalAbort);
  }
}

export async function testAiEndpointConnection(
  config: OpenAiEndpointConfig,
): Promise<void> {
  const timeoutMs = config.timeoutMs ?? 12_000;
  const baseUrl = normalizeAiBaseUrl(config.baseUrl, config.provider);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/models`, {
      headers: buildAiHeaders(config.apiKey, false),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(
        `服务返回 HTTP ${response.status}；请核对地址、Key 和接口兼容性。`,
      );
    }
  } catch (error) {
    if (timedOut) {
      throw new AiTimeoutError(timeoutMs, false);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
