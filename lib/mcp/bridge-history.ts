import { validateMcpEndpoint } from "./client";

export const BRIDGE_HISTORY_STORAGE_KEY = "autojsstudio.mcp.bridge-history.v1";
export const MAX_BRIDGE_HISTORY = 5;

export interface BridgeHistoryStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const SENSITIVE_QUERY_KEY_PATTERN =
  /(?:token|auth|authorization|key|api[-_]?key|secret|password|passwd|pwd|bearer|jwt|credential|sig|signature|session)/i;

const SENSITIVE_QUERY_VALUE_PATTERN = /^(?:bearer\s+|sk-|ghp_|eyJ[A-Za-z0-9_-]+\.)/i;

/**
 * Normalize a Bridge URL for history persistence and strictly strip any
 * credential/token query parameters. Never persists bearer tokens.
 */
export function sanitizeBridgeEndpointForHistory(raw: string): string | null {
  let normalized: string;
  try {
    normalized = validateMcpEndpoint(raw);
  } catch {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password || parsed.hash) {
    return null;
  }

  const keptParams: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    if (SENSITIVE_QUERY_KEY_PATTERN.test(key) || SENSITIVE_QUERY_VALUE_PATTERN.test(value.trim())) {
      return;
    }
    keptParams.push([key, value]);
  });

  parsed.search = "";
  for (const [key, value] of keptParams) {
    parsed.searchParams.append(key, value);
  }

  return parsed.toString().replace(/\/$/, "");
}

async function resolveStorage(storage?: BridgeHistoryStorage): Promise<BridgeHistoryStorage | null> {
  if (storage) return storage;
  try {
    const mod = await import("@react-native-async-storage/async-storage");
    return (mod.default ?? mod) as unknown as BridgeHistoryStorage;
  } catch {
    return null;
  }
}

export async function loadBridgeHistory(
  storage?: BridgeHistoryStorage,
): Promise<string[]> {
  try {
    const resolved = await resolveStorage(storage);
    if (!resolved) return [];
    const raw = await resolved.getItem(BRIDGE_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const clean = sanitizeBridgeEndpointForHistory(item);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      list.push(clean);
      if (list.length >= MAX_BRIDGE_HISTORY) break;
    }
    return list;
  } catch {
    return [];
  }
}

export async function rememberBridgeEndpoint(
  endpoint: string,
  storage?: BridgeHistoryStorage,
): Promise<string[]> {
  const resolved = await resolveStorage(storage);
  const existing = resolved ? await loadBridgeHistory(resolved) : [];
  const clean = sanitizeBridgeEndpointForHistory(endpoint);
  if (!clean) return existing;

  const next = [clean, ...existing.filter((item) => item !== clean)].slice(0, MAX_BRIDGE_HISTORY);
  if (resolved) {
    try {
      await resolved.setItem(BRIDGE_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // History is best-effort; never interrupt connection flow.
    }
  }
  return next;
}

export async function removeBridgeEndpoint(
  endpoint: string,
  storage?: BridgeHistoryStorage,
): Promise<string[]> {
  const resolved = await resolveStorage(storage);
  const existing = resolved ? await loadBridgeHistory(resolved) : [];
  const clean = sanitizeBridgeEndpointForHistory(endpoint);
  const target = clean ?? endpoint.trim();
  const next = existing.filter((item) => item !== target && item !== endpoint.trim());
  if (resolved) {
    try {
      await resolved.setItem(BRIDGE_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Best-effort persistence.
    }
  }
  return next;
}
