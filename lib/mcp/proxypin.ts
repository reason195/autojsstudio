import type { McpTool } from "./client";
import { parseToolResultText } from "./device-info";

/**
 * Tool names documented by ProxyPin's official MCP skill
 * (https://github.com/wanghongenpin/proxypin/blob/main/SKILL.md).
 */
export const PROXYPIN_READ_TOOLS = [
  "get_proxy_status",
  "list_histories",
  "list_flows",
  "search_flows",
  "get_flow_detail",
  "get_flow_body",
  "get_flow_messages",
  "get_ssl_proxying_list",
  "export_flow_curl",
  "list_rules",
] as const;

export const PROXYPIN_ACTION_TOOLS = [
  "replay_flow",
  "generate_code",
  "send_request",
  "create_rewrite",
  "update_rewrite",
  "remove_rewrite_rule",
  "create_redirect",
  "update_redirect",
  "remove_redirect_rule",
  "create_script",
  "update_script",
  "remove_script",
  "add_host",
  "remove_host",
  "set_hosts_enabled",
  "clear_session",
] as const;

export type ProxypinFlow = {
  id?: string;
  method?: string;
  url?: string;
  status?: string | number;
  mimeType?: string;
  durationMs?: string | number;
  size?: string | number;
  raw: Record<string, unknown>;
};

export type ProxypinHistory = {
  id: string;
  label: string;
  raw: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when the endpoint/tool list looks like a ProxyPin MCP server. */
export function isProxypinSession(endpoint: string, tools: McpTool[]): boolean {
  if (/:9127(?:\/|$)/.test(endpoint)) return true;
  return tools.some((tool) => tool.name === "get_proxy_status" || tool.name === "list_flows");
}

export function findProxypinTool(tools: McpTool[], name: string): McpTool | undefined {
  return tools.find((tool) => tool.name === name);
}

/** Extract JSON (or plain text) from an MCP tools/call result. */
export function parseMcpResult(result: unknown): unknown {
  if (isRecord(result) && result.structuredContent !== undefined) {
    return result.structuredContent;
  }
  const text = parseToolResultText(result);
  if (!text) return result;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return text;
    }
  }
  return text;
}

function pickString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function toFlow(value: unknown): ProxypinFlow | null {
  if (!isRecord(value)) return null;
  const request = isRecord(value.request) ? value.request : undefined;
  const response = isRecord(value.response) ? value.response : undefined;
  const url =
    pickString(value, ["url", "requestUrl", "uri", "path"]) ??
    (request ? pickString(request, ["url", "uri", "path", "requestUrl"]) : undefined) ??
    (() => {
      const host = pickString(value, ["host", "domain"]) ?? (request ? pickString(request, ["host", "domain"]) : undefined);
      if (!host) return undefined;
      const path = pickString(value, ["path", "urlPath"]) ?? (request ? pickString(request, ["path", "urlPath"]) : "") ?? "";
      return `${host}${path}`;
    })();
  if (!url) return null;
  return {
    id: pickString(value, ["id", "flowId", "requestId", "index"]),
    method: pickString(value, ["method", "requestMethod"]) ?? (request ? pickString(request, ["method"]) : undefined),
    url,
    status:
      pickString(value, ["status", "statusCode", "responseStatus", "code"]) ??
      (response ? pickString(response, ["status", "statusCode", "code"]) : undefined),
    mimeType:
      pickString(value, ["mimeType", "contentType", "responseType"]) ??
      (response ? pickString(response, ["mimeType", "contentType"]) : undefined),
    durationMs: pickString(value, ["duration", "durationMs", "time"]),
    size: pickString(value, ["size", "bodySize", "responseSize"]),
    raw: value,
  };
}

function findFlowArray(value: unknown, depth = 0): unknown[] | undefined {
  if (depth > 5 || value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const parsed = parseMcpResult(value);
    return parsed === value ? undefined : findFlowArray(parsed, depth + 1);
  }
  if (Array.isArray(value)) {
    if (value.some((item) => isRecord(item) && (pickString(item, ["url", "requestUrl", "uri", "path"]) || pickString(item, ["id", "flowId"])))) {
      return value;
    }
    for (const item of value) {
      const nested = findFlowArray(item, depth + 1);
      if (nested) return nested;
    }
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  for (const key of ["flows", "histories", "data", "items", "list", "result", "requests", "content", "structuredContent", "text"]) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      const nested = findFlowArray(value[key], depth + 1);
      if (nested) return nested;
    }
  }
  return undefined;
}

export function extractFlows(value: unknown): ProxypinFlow[] {
  const parsed = typeof value === "string" ? parseMcpResult(value) : value;
  const list = findFlowArray(parsed);
  if (!list) return [];
  return list.map(toFlow).filter((item): item is ProxypinFlow => Boolean(item));
}

export function extractHistories(value: unknown): ProxypinHistory[] {
  const parsed = typeof value === "string" ? parseMcpResult(value) : value;
  const list = findFlowArray(parsed) ?? (Array.isArray(parsed) ? parsed : undefined);
  const records = list ?? (isRecord(parsed) && Array.isArray(parsed.histories) ? parsed.histories : []);
  const seen = new Set<string>();
  const result: ProxypinHistory[] = [];
  for (const item of records) {
    if (!isRecord(item)) continue;
    const id = pickString(item, ["id", "historyId", "name", "fileName"]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      label: pickString(item, ["name", "title", "label", "time", "createdAt", "fileName"]) ?? id,
      raw: item,
    });
  }
  return result;
}

export function formatFlowTitle(flow: ProxypinFlow): string {
  return `${flow.method ?? "GET"} ${flow.url ?? ""}`.trim();
}
