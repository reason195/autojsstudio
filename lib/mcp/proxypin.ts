import type { Block, BlockType } from "../autojs/models";
import { isRecord } from "../shared/guards";
import type { McpTool } from "./client";
import { parseToolResultText } from "./device-info";
import type { McpSession } from "./session";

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
  /** list_flows 会直接给 host，缺省时由 url 反推。 */
  host?: string;
  status?: string | number;
  mimeType?: string;
  durationMs?: string | number;
  size?: string | number;
  time?: string;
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
    host:
      pickString(value, ["host", "domain"]) ??
      (request ? pickString(request, ["host", "domain"]) : undefined) ??
      (() => {
        try {
          return new URL(url).host;
        } catch {
          return undefined;
        }
      })(),
    status:
      pickString(value, ["status", "statusCode", "responseStatus", "code"]) ??
      (response ? pickString(response, ["status", "statusCode", "code"]) : undefined),
    mimeType:
      pickString(value, ["mimeType", "contentType", "responseType"]) ??
      (response ? pickString(response, ["mimeType", "contentType"]) : undefined),
    durationMs: pickString(value, ["duration", "durationMs", "time"]),
    size: pickString(value, ["size", "bodySize", "responseSize"]),
    time: pickString(value, ["time", "createdAt", "timestamp", "startTime"]),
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

const STATIC_ASSET_RE =
  /\.(png|jpe?g|gif|webp|bmp|svg|ico|css|js|mjs|map|woff2?|ttf|otf|eot|mp4|m3u8)$/i;
const TELEMETRY_PATH_RE =
  /\/(log|logs|event|events|monitor|track|tracklog|report|beacon|metrics)(\/|$)/i;

export function pathOf(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).pathname;
  } catch {
    return url.split("?")[0] ?? "";
  }
}

export function hostOf(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/** 真机上埋点/图片能占一半以上，列表默认只留业务请求。 */
export function isBusinessFlow(flow: ProxypinFlow): boolean {
  const path = pathOf(flow.url);
  if (STATIC_ASSET_RE.test(path)) return false;
  if (TELEMETRY_PATH_RE.test(path)) return false;
  return true;
}

export type ProxypinTaskItem = {
  name: string;
  desc?: string;
  waitSec?: number;
  doText?: string;
  done?: boolean;
};

/** 取出响应正文（ProxyPin 同样是 { text, truncated, ... } 分页对象）。 */
export function extractResponseBodyText(detail: unknown): string {
  if (!isRecord(detail)) return "";
  const response = isRecord(detail.response) ? detail.response : undefined;
  const raw =
    (response && (response.body ?? response.text ?? response.data)) ??
    detail.responseBody ??
    detail.body;
  if (typeof raw === "string") return raw;
  if (isRecord(raw) && typeof raw.text === "string") return raw.text;
  return "";
}

const TASK_ARRAY_KEYS = ["taskList", "tasks", "list", "items"];
const TASK_NAME_KEYS = ["assignmentName", "taskName", "name", "title"];
const TASK_DESC_KEYS = ["assignmentDesc", "taskDesc", "desc", "description", "subTitle"];
const TASK_DO_KEYS = ["doText", "buttonText", "actionText", "btnText"];
const TASK_WAIT_KEYS = ["waitDuration", "waitSec", "browseDuration", "duration", "stayTime"];
const TASK_DONE_KEYS = ["finished", "completed", "isFinish", "done"];

function looksLikeTaskArray(value: unknown): value is Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  const first = value[0];
  return isRecord(first) && TASK_NAME_KEYS.some((key) => pickString(first, [key]));
}

function findTaskArray(node: unknown, depth = 0): Record<string, unknown>[] | null {
  if (depth > 5 || !isRecord(node)) return null;
  for (const key of TASK_ARRAY_KEYS) {
    const candidate = node[key];
    if (looksLikeTaskArray(candidate)) return candidate;
  }
  for (const child of Object.values(node)) {
    const found = findTaskArray(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function pickNested(item: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (item[key] !== undefined) return item[key];
  }
  for (const child of Object.values(item)) {
    if (!isRecord(child)) continue;
    for (const key of keys) {
      if (child[key] !== undefined) return child[key];
    }
    for (const grand of Object.values(child)) {
      if (!isRecord(grand)) continue;
      for (const key of keys) {
        if (grand[key] !== undefined) return grand[key];
      }
    }
  }
  return undefined;
}

/**
 * 从任务接口响应里提取任务清单（京东是 rs.beanTask.taskList / common_task_list / bff_rightsCenter_jdInteractTask）。
 * 提取到的清单可以直接变成「点击任务 → 浏览 N 秒 → 领取奖励」的步骤骨架。
 */
export function extractTaskList(detail: unknown): ProxypinTaskItem[] {
  const text = extractResponseBodyText(detail);
  if (!text.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const list = findTaskArray(parsed);
  if (!list) return [];
  return list
    .map((item): ProxypinTaskItem | null => {
      const name = pickString(item, TASK_NAME_KEYS);
      if (!name) return null;
      const waitRaw = pickNested(item, TASK_WAIT_KEYS);
      const doneRaw = pickNested(item, TASK_DONE_KEYS);
      const doText = pickNested(item, TASK_DO_KEYS);
      return {
        name,
        desc: pickString(item, TASK_DESC_KEYS),
        doText: typeof doText === "string" ? doText : undefined,
        waitSec: typeof waitRaw === "number" ? Math.round(waitRaw) : undefined,
        done: typeof doneRaw === "boolean" ? doneRaw : undefined,
      };
    })
    .filter((item): item is ProxypinTaskItem => item !== null);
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
const REDACTED_HEADER_VALUE = "REDACTED_CREDENTIAL";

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

  // ProxyPin 的 body 常常是分页对象 { available, text, truncated, total }，直接塞进代码生成会变成元数据，
  // 这里统一取出真正的正文，代码里才能带上请求体。
  const rawBody =
    (request && (request.body ?? request.requestBody ?? request.text ?? request.data)) ??
    root.requestBody ??
    root.body ??
    (nestedRaw && (nestedRaw.requestBody ?? nestedRaw.body));
  const body = isRecord(rawBody) && typeof rawBody.text === "string" ? rawBody.text : rawBody;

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
        `    ${JSON.stringify(key)}: ${JSON.stringify(REDACTED_HEADER_VALUE)}, // 已脱敏`,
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
    `var res = http.request(${JSON.stringify(safeUrl)}, {`,
    ...optionsLines,
    "});",
    'console.log("status:", res.statusCode);',
    "console.log(res.body.string());",
  ].join("\n");
}

export function buildAutoJsHttpRequestBlock(detail: ProxyPinFlowDetail | ProxypinFlow): {
  type: BlockType;
  params: NonNullable<Block["params"]>;
} {
  const { method, url } = extractRequestParts(detail);
  const { url: safeUrl } = redactSensitiveUrl(url);
  const headerComment = `// [TAP:httpRequest] ${method} ${safeUrl || "HTTP 请求"}`;
  const snippet = generateAutoJsHttpSnippet(detail)
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
  return {
    type: "rawJs",
    params: {
      code: [
        headerComment,
        "(function () {",
        "  try {",
        snippet,
        "  } catch (e) {",
        '    console.error("HTTP 请求失败:", e);',
        "  }",
        "})();",
      ].join("\n"),
    },
  };
}

export const JD_DEFAULT_TRAFFIC_KEYWORDS = [
  "common_task",
  "common_do_task",
  "interact_",
  "luban_",
  "queryInteractive",
  "jxzy_",
  "jd.com",
] as const;

export type TrafficEndpointSummary = {
  host: string;
  path: string;
  method: string;
  count: number;
  statuses: number[];
};

export type TrafficBusinessError = {
  flowId?: string;
  method: string;
  url: string;
  httpStatus?: number;
  bizCode?: string | number;
  message: string;
  kind: "http" | "biz_code" | "risk_keyword";
};

export type TrafficWindowOptions = {
  historyId?: string | number;
  limit?: number;
  inspectErrorBodies?: boolean;
  maxDetailChecks?: number;
};

export type TrafficWindowSummary = {
  sinceIso: string;
  sinceMs: number;
  totalFlows: number;
  businessFlows: number;
  matchedFlows: number;
  keywords: string[];
  hosts: { host: string; count: number }[];
  endpoints: TrafficEndpointSummary[];
  errors: TrafficBusinessError[];
  flows: ProxypinFlow[];
};

const RISK_RESPONSE_RE = /活动太火爆|风控|频繁|限流|验证码|risk|rate.?limit|captcha|blocked/i;
const BIZ_CODE_KEYS = ["code", "errCode", "errorCode", "retCode", "errno"] as const;
const BIZ_MSG_KEYS = [
  "msg",
  "message",
  "errMsg",
  "errorMsg",
  "subMsg",
  "echo",
  "retMessage",
] as const;
const OK_CODE_STRINGS = new Set(["0", "200", "0000", "ok", "success", "true"]);

export function inspectResponseBusinessError(
  bodyText: string,
  httpStatus?: number,
): Omit<TrafficBusinessError, "flowId" | "method" | "url"> | null {
  const trimmed = bodyText.trim();
  if (!trimmed) {
    if (httpStatus !== undefined && (httpStatus >= 400 || httpStatus === 0)) {
      return {
        httpStatus,
        message: httpStatus === 0 ? "请求无响应或被中断" : `HTTP ${httpStatus}`,
        kind: "http",
      };
    }
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    if (httpStatus !== undefined && (httpStatus >= 400 || httpStatus === 0)) {
      return { httpStatus, message: `HTTP ${httpStatus}`, kind: "http" };
    }
    if (RISK_RESPONSE_RE.test(trimmed)) {
      return {
        ...(httpStatus !== undefined ? { httpStatus } : {}),
        message: trimmed.slice(0, 120),
        kind: "risk_keyword",
      };
    }
    return null;
  }

  if (!isRecord(parsed)) {
    if (httpStatus !== undefined && (httpStatus >= 400 || httpStatus === 0)) {
      return { httpStatus, message: `HTTP ${httpStatus}`, kind: "http" };
    }
    return null;
  }

  let bizCode: string | number | undefined;
  for (const key of BIZ_CODE_KEYS) {
    const val = parsed[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      if (val !== 0 && val !== 200) {
        bizCode = val;
        break;
      }
    } else if (typeof val === "string" && val.trim()) {
      const normalized = val.trim().toLowerCase();
      if (!OK_CODE_STRINGS.has(normalized)) {
        bizCode = val.trim();
        break;
      }
    }
  }

  const explicitFail = parsed.success === false || parsed.ok === false;
  const msg = pickString(parsed, [...BIZ_MSG_KEYS]) ?? "";
  const isRisk = RISK_RESPONSE_RE.test(msg) || RISK_RESPONSE_RE.test(trimmed);

  if (httpStatus !== undefined && (httpStatus >= 400 || httpStatus === 0)) {
    return {
      httpStatus,
      ...(bizCode !== undefined ? { bizCode } : {}),
      message: msg || (httpStatus === 0 ? "请求无响应" : `HTTP ${httpStatus}`),
      kind: isRisk ? "risk_keyword" : "http",
    };
  }

  if (bizCode !== undefined || explicitFail || isRisk) {
    return {
      ...(httpStatus !== undefined ? { httpStatus } : {}),
      ...(bizCode !== undefined ? { bizCode } : {}),
      message:
        msg ||
        (bizCode !== undefined
          ? `业务错误码 ${bizCode}`
          : isRisk
            ? "疑似风控/限流响应"
            : "业务返回失败"),
      kind: isRisk ? "risk_keyword" : "biz_code",
    };
  }

  return null;
}

function parseFlowTimestampMs(flow: ProxypinFlow): number | null {
  const candidates = [
    flow.time,
    pickString(flow.raw, ["createdAt", "timestamp", "startTime", "time"]),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 1_000_000_000_000) return asNum;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function flowEndpointPath(url?: string): string {
  const basePath = pathOf(url);
  if (!url) return basePath;
  try {
    const parsed = new URL(url);
    const fn = parsed.searchParams.get("functionId");
    return fn ? `${basePath}?functionId=${fn}` : basePath;
  } catch {
    return basePath;
  }
}

function flowMatchesKeywords(flow: ProxypinFlow, loweredKeywords: string[]): boolean {
  if (loweredKeywords.length === 0) return true;
  const haystack = [
    flow.url ?? "",
    flow.host ?? "",
    flow.method ?? "",
    pickString(flow.raw, ["path", "urlPath"]) ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return loweredKeywords.some((kw) => haystack.includes(kw));
}

/**
 * 统计指定时间窗内 ProxyPin 新增流量：总量、新增域名、接口列表，以及 HTTP >= 400 / 业务错误码（如 3004 活动太火爆）。
 * keywords 留空时统计全量新增流量，传入关键词时只聚焦匹配流量。
 */
export async function summarizeTrafficWindow(
  session: McpSession,
  sinceIso: string | number,
  keywords?: string[],
  options: TrafficWindowOptions = {},
): Promise<TrafficWindowSummary> {
  const listTool = findProxypinTool(session.tools, "list_flows");
  if (!listTool) {
    throw new Error("当前 ProxyPin Bridge 没有提供 list_flows 工具。");
  }

  const parsedSince =
    typeof sinceIso === "number" ? sinceIso : Date.parse(String(sinceIso || "").trim());
  const sinceMs = Number.isFinite(parsedSince) && parsedSince > 0 ? Math.round(parsedSince) : 0;
  const normalizedSinceIso =
    typeof sinceIso === "string" && sinceIso.trim()
      ? sinceIso.trim()
      : sinceMs > 0
        ? new Date(sinceMs).toISOString()
        : new Date(0).toISOString();

  const cleanKeywords = (keywords ?? []).map((kw) => kw.trim()).filter(Boolean);
  const loweredKeywords = cleanKeywords.map((kw) => kw.toLowerCase());

  const args: Record<string, unknown> = { limit: options.limit ?? 100 };
  if (sinceMs > 0) args.since_ms = sinceMs;
  if (options.historyId !== undefined) args.history_id = options.historyId;

  const listResult = await session.client.callTool(
    listTool,
    args,
    session.mode,
    session.protocolVersion,
  );
  const allFlows = extractFlows(parseMcpResult(listResult));

  const windowFlows =
    sinceMs > 0
      ? allFlows.filter((flow) => {
          const ts = parseFlowTimestampMs(flow);
          return ts === null || ts >= sinceMs;
        })
      : allFlows;

  const matchedFlows = windowFlows.filter((flow) => flowMatchesKeywords(flow, loweredKeywords));
  const businessFlows = matchedFlows.filter((flow) => isBusinessFlow(flow));

  const hostCounts = new Map<string, number>();
  const endpointMap = new Map<string, TrafficEndpointSummary>();
  for (const flow of matchedFlows) {
    const host = flow.host?.trim() || hostOf(flow.url) || "unknown";
    hostCounts.set(host, (hostCounts.get(host) ?? 0) + 1);

    if (!isBusinessFlow(flow)) continue;
    const method = (flow.method ?? "GET").toUpperCase();
    const path = flowEndpointPath(flow.url) || "/";
    const key = `${method} ${host}${path}`;
    const statusNum = Number(flow.status);
    const existing = endpointMap.get(key);
    if (existing) {
      existing.count += 1;
      if (Number.isFinite(statusNum) && !existing.statuses.includes(statusNum)) {
        existing.statuses.push(statusNum);
      }
    } else {
      endpointMap.set(key, {
        host,
        path,
        method,
        count: 1,
        statuses: Number.isFinite(statusNum) ? [statusNum] : [],
      });
    }
  }

  const hosts = [...hostCounts.entries()]
    .map(([host, count]) => ({ host, count }))
    .sort((a, b) => b.count - a.count);

  const endpoints = [...endpointMap.values()].sort((a, b) => b.count - a.count);

  const errors: TrafficBusinessError[] = [];
  const recordedFlowIds = new Set<string>();
  const detailTool = findProxypinTool(session.tools, "get_flow_detail");
  const inspectBodies = options.inspectErrorBodies !== false;
  const maxDetailChecks = options.maxDetailChecks ?? 15;
  let detailChecks = 0;

  for (const flow of matchedFlows) {
    const method = (flow.method ?? "GET").toUpperCase();
    const url = flow.url ?? "";
    const statusNum = Number(flow.status);
    const httpStatus = Number.isFinite(statusNum) ? statusNum : undefined;

    let bodyText = extractResponseBodyText(flow.raw);
    if (!bodyText && inspectBodies && detailTool && flow.id && isBusinessFlow(flow)) {
      if (detailChecks < maxDetailChecks) {
        detailChecks += 1;
        try {
          const detailArgs: Record<string, unknown> = { id: flow.id };
          if (options.historyId !== undefined) detailArgs.history_id = options.historyId;
          const detailRaw = await session.client.callTool(
            detailTool,
            detailArgs,
            session.mode,
            session.protocolVersion,
          );
          bodyText = extractResponseBodyText(parseMcpResult(detailRaw));
        } catch {
          // 单条详情读取失败不阻断整体窗口汇总。
        }
      }
    }

    const issue = inspectResponseBusinessError(bodyText, httpStatus);
    if (issue) {
      if (flow.id) {
        if (recordedFlowIds.has(flow.id)) continue;
        recordedFlowIds.add(flow.id);
      }
      errors.push({
        ...(flow.id ? { flowId: flow.id } : {}),
        method,
        url,
        ...issue,
      });
    }
  }

  return {
    sinceIso: normalizedSinceIso,
    sinceMs,
    totalFlows: windowFlows.length,
    businessFlows: businessFlows.length,
    matchedFlows: matchedFlows.length,
    keywords: cleanKeywords,
    hosts,
    endpoints,
    errors,
    flows: matchedFlows,
  };
}
