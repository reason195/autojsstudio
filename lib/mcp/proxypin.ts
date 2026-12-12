import { isRecord } from "../shared/guards";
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

export type ProxyPinFlowDetail = {
  method?: string;
  url?: string;
  headers?: Record<string, unknown>;
  requestHeaders?: Record<string, unknown>;
  body?: unknown;
  requestBody?: unknown;
  request?: Record<string, unknown>;
  raw?: Record<string, unknown>;
};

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
      const host =
        pickString(value, ["host", "domain"]) ??
        (request ? pickString(request, ["host", "domain"]) : undefined);
      if (!host) return undefined;
      const path =
        pickString(value, ["path", "urlPath"]) ??
        (request ? pickString(request, ["path", "urlPath"]) : "") ??
        "";
      return `${host}${path}`;
    })();
  if (!url) return null;
  return {
    id: pickString(value, ["id", "flowId", "requestId", "index"]),
    method:
      pickString(value, ["method", "requestMethod"]) ??
      (request ? pickString(request, ["method"]) : undefined),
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
    if (
      value.some(
        (item) =>
          isRecord(item) &&
          (pickString(item, ["url", "requestUrl", "uri", "path"]) ||
            pickString(item, ["id", "flowId"])),
      )
    ) {
      return value;
    }
    for (const item of value) {
      const nested = findFlowArray(item, depth + 1);
      if (nested) return nested;
    }
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  for (const key of [
    "flows",
    "histories",
    "data",
    "items",
    "list",
    "result",
    "requests",
    "content",
    "structuredContent",
    "text",
  ]) {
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
  const records =
    list ?? (isRecord(parsed) && Array.isArray(parsed.histories) ? parsed.histories : []);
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

const SKIPPED_REQUEST_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "accept-encoding",
  "transfer-encoding",
]);

const SENSITIVE_HEADER_PATTERN =
  /(?:^authorization$|^proxy-authorization$|^cookie$|^set-cookie$|token|api[-_]?key|secret|session|passwd|password)/i;

const SENSITIVE_PARAM_PATTERN =
  /(?:token|api[-_]?key|secret|passwd|password|session[-_]?id|^session$|^auth(?:orization)?$|^cookie$|^sign(?:ature)?$|^sig$|^pwd$|^utsk$|[_-]auth$|[_-]sign(?:ature)?$)/i;

const REDACTED_PLACEHOLDER = "<请替换为有效凭证>";

function redactSensitiveUrl(rawUrl: string): { url: string; redactedKeys: string[] } {
  const redactedKeys: string[] = [];
  if (!rawUrl || !rawUrl.includes("?")) return { url: rawUrl, redactedKeys };
  try {
    const parsed = new URL(rawUrl);
    let changed = false;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_PARAM_PATTERN.test(key)) {
        if (!redactedKeys.includes(key)) redactedKeys.push(key);
        parsed.searchParams.set(key, "REDACTED");
        changed = true;
      }
    }
    return { url: changed ? parsed.toString() : rawUrl, redactedKeys };
  } catch {
    const qIdx = rawUrl.indexOf("?");
    const base = rawUrl.slice(0, qIdx);
    const hashIdx = rawUrl.indexOf("#", qIdx);
    const queryStr = hashIdx >= 0 ? rawUrl.slice(qIdx + 1, hashIdx) : rawUrl.slice(qIdx + 1);
    const hash = hashIdx >= 0 ? rawUrl.slice(hashIdx) : "";
    const params = new URLSearchParams(queryStr);
    let changed = false;
    for (const key of Array.from(params.keys())) {
      if (SENSITIVE_PARAM_PATTERN.test(key)) {
        if (!redactedKeys.includes(key)) redactedKeys.push(key);
        params.set(key, "REDACTED");
        changed = true;
      }
    }
    return { url: changed ? `${base}?${params.toString()}${hash}` : rawUrl, redactedKeys };
  }
}

function redactSensitiveJson(value: unknown, redactedKeys: string[], depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveJson(item, redactedKeys, depth + 1));
  }
  if (!isRecord(value)) return value;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (
      SENSITIVE_PARAM_PATTERN.test(key) &&
      child !== undefined &&
      child !== null &&
      child !== ""
    ) {
      if (!redactedKeys.includes(key)) redactedKeys.push(key);
      next[key] = REDACTED_PLACEHOLDER;
    } else {
      next[key] = redactSensitiveJson(child, redactedKeys, depth + 1);
    }
  }
  return next;
}

function normalizeHeaderEntries(rawHeaders: unknown): [string, string][] {
  if (!rawHeaders) return [];
  const entries: [string, string][] = [];
  if (isRecord(rawHeaders)) {
    for (const [key, value] of Object.entries(rawHeaders)) {
      const cleanKey = key.trim();
      if (!cleanKey) continue;
      if (Array.isArray(value)) {
        const joined = value
          .map((item) => String(item ?? ""))
          .filter(Boolean)
          .join("; ");
        entries.push([cleanKey, joined]);
      } else if (value !== undefined && value !== null) {
        entries.push([cleanKey, String(value)]);
      }
    }
  } else if (Array.isArray(rawHeaders)) {
    for (const item of rawHeaders) {
      if (isRecord(item) && typeof item.name === "string") {
        entries.push([item.name.trim(), String(item.value ?? "")]);
      }
    }
  }
  return entries;
}

function extractRequestParts(detail: ProxyPinFlowDetail | ProxypinFlow): {
  method: string;
  url: string;
  headers: [string, string][];
  body: unknown;
} {
  const root: Record<string, unknown> = isRecord(detail) ? detail : {};
  const nestedRaw = isRecord(root.raw) ? root.raw : undefined;
  const request =
    (isRecord(root.request) ? root.request : undefined) ??
    (nestedRaw && isRecord(nestedRaw.request) ? nestedRaw.request : undefined);

  const methodRaw =
    pickString(root, ["method", "requestMethod"]) ??
    (request ? pickString(request, ["method", "requestMethod"]) : undefined) ??
    (nestedRaw ? pickString(nestedRaw, ["method", "requestMethod"]) : undefined) ??
    "GET";

  const url =
    pickString(root, ["url", "requestUrl", "uri"]) ??
    (request ? pickString(request, ["url", "requestUrl", "uri", "path"]) : undefined) ??
    (nestedRaw ? pickString(nestedRaw, ["url", "requestUrl", "uri"]) : undefined) ??
    "";

  const headersSource =
    (request && (request.headers ?? request.requestHeaders)) ??
    root.requestHeaders ??
    root.headers ??
    (nestedRaw && (nestedRaw.requestHeaders ?? nestedRaw.headers));

  const body =
    (request && (request.body ?? request.requestBody ?? request.text ?? request.data)) ??
    root.requestBody ??
    root.body ??
    (nestedRaw && (nestedRaw.requestBody ?? nestedRaw.body));

  return {
    method: methodRaw.toUpperCase(),
    url,
    headers: normalizeHeaderEntries(headersSource),
    body,
  };
}

/**
 * Convert a captured ProxyPin flow detail into an AutoJs6 (Rhino) `http.request`
 * JavaScript snippet, redacting sensitive auth/cookie headers with placeholders.
 */
export function generateAutoJsHttpSnippet(detail: ProxyPinFlowDetail | ProxypinFlow): string {
  const { method, url, headers, body } = extractRequestParts(detail);

  const { url: safeUrl, redactedKeys: redactedQueryKeys } = redactSensitiveUrl(url);
  const redactedHeaderNames: string[] = [];
  const redactedBodyKeys: string[] = [];
  const headerLines: string[] = [];
  let contentType = "";

  for (const [key, value] of headers) {
    const lower = key.toLowerCase();
    if (SKIPPED_REQUEST_HEADERS.has(lower)) continue;
    if (lower === "content-type") {
      contentType = value;
    }
    if (SENSITIVE_HEADER_PATTERN.test(key)) {
      redactedHeaderNames.push(key);
      headerLines.push(
        `    ${JSON.stringify(key)}: ${JSON.stringify(REDACTED_PLACEHOLDER)}, // 已脱敏`,
      );
    } else {
      headerLines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
    }
  }

  const optionsLines: string[] = [`  method: ${JSON.stringify(method)},`];
  if (headerLines.length > 0) {
    optionsLines.push(`  headers: {\n${headerLines.join("\n")}\n  },`);
  }

  const hasBody =
    body !== undefined &&
    body !== null &&
    !(typeof body === "string" && body.length === 0) &&
    method !== "GET" &&
    method !== "HEAD";

  if (hasBody) {
    const lowerCt = contentType.toLowerCase();
    if (typeof body === "string") {
      const trimmed = body.trim();
      const looksJson =
        lowerCt.includes("application/json") ||
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"));
      if (looksJson) {
        try {
          const parsed: unknown = JSON.parse(trimmed);
          const safeBody = redactSensitiveJson(parsed, redactedBodyKeys);
          optionsLines.push(`  contentType: ${JSON.stringify(contentType || "application/json")},`);
          optionsLines.push(
            `  body: JSON.stringify(${JSON.stringify(safeBody, null, 2).replace(/\n/g, "\n  ")}),`,
          );
        } catch {
          if (contentType) optionsLines.push(`  contentType: ${JSON.stringify(contentType)},`);
          optionsLines.push(`  body: ${JSON.stringify(body)},`);
        }
      } else {
        if (contentType) {
          optionsLines.push(`  contentType: ${JSON.stringify(contentType)},`);
        }
        optionsLines.push(`  body: ${JSON.stringify(body)},`);
      }
    } else {
      const safeBody = redactSensitiveJson(body, redactedBodyKeys);
      optionsLines.push(`  contentType: ${JSON.stringify(contentType || "application/json")},`);
      optionsLines.push(
        `  body: JSON.stringify(${JSON.stringify(safeBody, null, 2).replace(/\n/g, "\n  ")}),`,
      );
    }
  }

  const comments: string[] = ["// 由 ProxyPin 抓包生成的 AutoJs6 (Rhino) http.request 片段"];
  if (redactedHeaderNames.length > 0) {
    comments.push(
      `// 注意：敏感请求头（${redactedHeaderNames.join(", ")}）已自动脱敏，运行前请替换为有效凭证`,
    );
  }
  if (redactedQueryKeys.length > 0) {
    comments.push(
      `// 注意：URL 敏感参数（${redactedQueryKeys.join(", ")}）已脱敏为 REDACTED，运行前请替换`,
    );
  }
  if (redactedBodyKeys.length > 0) {
    comments.push(
      `// 注意：请求体敏感字段（${redactedBodyKeys.join(", ")}）已自动脱敏，运行前请替换`,
    );
  }

  return [
    ...comments,
    `const res = http.request(${JSON.stringify(safeUrl)}, {`,
    ...optionsLines,
    "});",
    'console.log("status:", res.statusCode);',
    "console.log(res.body.string());",
  ].join("\n");
}
