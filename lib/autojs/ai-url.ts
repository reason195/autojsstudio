import type { AiProviderKind } from "./ai-types";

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
