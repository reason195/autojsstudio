import {
  CURRENT_MCP_PROTOCOL,
  LEGACY_MCP_PROTOCOL,
  McpClient,
  McpClientError,
  type ProtocolMode,
} from "./client";
import { sanitizeBridgeEndpointForHistory, type BridgeHistoryStorage } from "./bridge-history";
import type { McpSession } from "./session";

export const DEFAULT_PROXYPIN_ENDPOINT = "http://127.0.0.1:9127/mcp";
export const PROXYPIN_ENDPOINT_STORAGE_KEY = "autojsstudio.mcp.proxypin-endpoint.v1";

export type ConnectMcpOptions = {
  endpoint: string;
  bearerToken?: string;
  preferredMode?: ProtocolMode;
  preferredVersion?: string;
};

/**
 * Connects to any MCP server (e.g. AutoJs6 MCP Bridge or ProxyPin MCP) using the
 * standard modern-first handshake with automatic version negotiation and legacy fallback.
 */
export async function connectMcpSession(options: ConnectMcpOptions): Promise<McpSession> {
  const targetEndpoint = options.endpoint.trim();
  if (!targetEndpoint) {
    throw new Error("请填写 MCP 服务地址。");
  }
  const targetToken = options.bearerToken?.trim() || undefined;
  const preferredMode: ProtocolMode = options.preferredMode ?? "modern";
  const preferredVersion = options.preferredVersion ?? CURRENT_MCP_PROTOCOL;

  const attempt = async (attemptMode: ProtocolMode, version: string): Promise<McpSession> => {
    const client = new McpClient({ endpoint: targetEndpoint, bearerToken: targetToken });
    try {
      const tools = await client.listTools(attemptMode, version);
      return {
        client,
        tools,
        mode: attemptMode,
        protocolVersion: attemptMode === "legacy" ? LEGACY_MCP_PROTOCOL : version,
        endpoint: client.endpoint,
      };
    } catch (error) {
      if (error instanceof McpClientError && error.supportedVersions?.length) {
        const modern = error.supportedVersions.find((item) => item.startsWith("2026-"));
        if (modern && modern !== version) {
          const retry = new McpClient({ endpoint: targetEndpoint, bearerToken: targetToken });
          const tools = await retry.listTools("modern", modern);
          return {
            client: retry,
            tools,
            mode: "modern",
            protocolVersion: modern,
            endpoint: retry.endpoint,
          };
        }
      }
      throw error;
    }
  };

  try {
    return await attempt(preferredMode, preferredVersion);
  } catch (error) {
    const isAuthOrNetwork =
      !(error instanceof McpClientError) ||
      error.status === undefined ||
      error.status === 401 ||
      error.status === 403;
    const legacyPossible =
      !isAuthOrNetwork &&
      preferredMode === "modern" &&
      (error.legacyCompatible ||
        Boolean(error.supportedVersions?.some((item) => item.startsWith("2025-"))) ||
        error.rpcCode === -32600);
    if (!legacyPossible) throw error;
    return await attempt("legacy", LEGACY_MCP_PROTOCOL);
  }
}

async function resolveStorage(
  storage?: BridgeHistoryStorage,
): Promise<BridgeHistoryStorage | null> {
  if (storage) return storage;
  try {
    const mod = await import("@react-native-async-storage/async-storage");
    return mod.default;
  } catch {
    return null;
  }
}

export async function loadProxypinEndpoint(storage?: BridgeHistoryStorage): Promise<string> {
  try {
    const resolved = await resolveStorage(storage);
    if (!resolved) return DEFAULT_PROXYPIN_ENDPOINT;
    const raw = await resolved.getItem(PROXYPIN_ENDPOINT_STORAGE_KEY);
    const cleaned = raw ? sanitizeBridgeEndpointForHistory(raw) : null;
    return cleaned ?? DEFAULT_PROXYPIN_ENDPOINT;
  } catch {
    return DEFAULT_PROXYPIN_ENDPOINT;
  }
}

export async function saveProxypinEndpoint(
  endpoint: string,
  storage?: BridgeHistoryStorage,
): Promise<string | null> {
  const cleaned = sanitizeBridgeEndpointForHistory(endpoint);
  if (!cleaned) return null;
  try {
    const resolved = await resolveStorage(storage);
    if (resolved) {
      await resolved.setItem(PROXYPIN_ENDPOINT_STORAGE_KEY, cleaned);
    }
  } catch {
    // Non-critical persistence error; ignore silently.
  }
  return cleaned;
}
