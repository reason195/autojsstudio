import { isRecord } from "../shared/guards";
import {
  classifyRpcErrorObject,
  formatHttpAuthError,
  type AutoJsMcpErrorCode,
} from "./error-codes";

export const CURRENT_MCP_PROTOCOL = "2026-07-28";
export const LEGACY_MCP_PROTOCOL = "2025-11-25";
const LEGACY_VERSIONS = new Set(["2025-11-25", "2025-06-18", "2025-03-26"]);
const CLIENT_INFO = { name: "AutoJs6MobileStudio", version: "0.2.0" };

type JsonRecord = Record<string, unknown>;
type McpResult = JsonRecord;
export type ProtocolMode = "modern" | "legacy";
export type McpTool = {
  name: string;
  description?: string;
  inputSchema: JsonRecord;
};
type ParamHeaderDescriptor = {
  path: string[];
  headerName: string;
  valueType: "string" | "integer" | "boolean";
};
export type McpRequestPreview = {
  endpoint: string;
  operation: string;
  toolName?: string;
  parameterJson: string;
  headers: Record<string, string>;
  requestBodies: { title: string; body: string }[];
};

export class McpClientError extends Error {
  readonly status?: number;
  readonly rpcCode?: number;
  readonly errorCode?: AutoJsMcpErrorCode;
  readonly retryAfterMs?: number;
  readonly fingerprint?: string;
  readonly supportedVersions?: string[];
  readonly legacyCompatible: boolean;

  constructor(
    message: string,
    options: {
      status?: number;
      rpcCode?: number;
      errorCode?: AutoJsMcpErrorCode;
      retryAfterMs?: number;
      fingerprint?: string;
      supportedVersions?: string[];
      legacyCompatible?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "McpClientError";
    this.status = options.status;
    this.rpcCode = options.rpcCode;
    this.errorCode = options.errorCode;
    this.retryAfterMs = options.retryAfterMs;
    this.fingerprint = options.fingerprint;
    this.supportedVersions = options.supportedVersions;
    this.legacyCompatible = options.legacyCompatible ?? false;
  }
}

export function validateMcpEndpoint(input: string): string {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    throw new McpClientError("请输入完整的 http:// 或 https:// MCP Bridge 地址。");
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.hash
  ) {
    throw new McpClientError(
      "Bridge 地址必须是有效的 HTTP(S) endpoint，且不能在 URL 中嵌入账号、密码或片段。",
    );
  }
  return parsed.toString().replace(/\/$/, "");
}

function safeMeta(protocolVersion: string) {
  return {
    "io.modelcontextprotocol/protocolVersion": protocolVersion,
    "io.modelcontextprotocol/clientInfo": CLIENT_INFO,
    "io.modelcontextprotocol/clientCapabilities": {},
  };
}

export function buildModernRequest(
  method: string,
  params: JsonRecord,
  protocolVersion = CURRENT_MCP_PROTOCOL,
  id = 1,
): JsonRecord {
  return {
    jsonrpc: "2.0",
    id,
    method,
    params: { ...params, _meta: safeMeta(protocolVersion) },
  };
}

function isHttpToken(value: string): boolean {
  return /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(value);
}

function inspectHeaderExtensions(schema: unknown): {
  descriptors: ParamHeaderDescriptor[];
  error?: string;
} {
  const descriptors: ParamHeaderDescriptor[] = [];
  const names = new Set<string>();
  let error: string | undefined;

  const visit = (node: unknown, path: string[], staticallyReachable: boolean) => {
    if (error || !isRecord(node)) return;
    if (Object.prototype.hasOwnProperty.call(node, "x-mcp-header")) {
      const headerName = node["x-mcp-header"];
      const valueType = node.type;
      if (!staticallyReachable) error = "x-mcp-header is not reachable through object properties";
      else if (typeof headerName !== "string" || !isHttpToken(headerName))
        error = "invalid x-mcp-header field name";
      else if (!["string", "integer", "boolean"].includes(String(valueType)))
        error = "x-mcp-header supports only string, integer, or boolean fields";
      else if (names.has(headerName.toLowerCase())) error = "duplicate x-mcp-header field name";
      else {
        names.add(headerName.toLowerCase());
        descriptors.push({
          path,
          headerName,
          valueType: valueType as ParamHeaderDescriptor["valueType"],
        });
      }
    }

    const properties = node.properties;
    if (isRecord(properties)) {
      for (const [key, value] of Object.entries(properties))
        visit(value, [...path, key], staticallyReachable);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "properties" || key === "x-mcp-header") continue;
      if (Array.isArray(value)) {
        for (const item of value) visit(item, path, false);
      } else if (isRecord(value)) {
        visit(value, path, false);
      }
    }
  };

  visit(schema, [], true);
  return { descriptors, error };
}

export function validateToolDefinition(value: unknown): value is McpTool {
  if (
    !isRecord(value) ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    !isRecord(value.inputSchema)
  )
    return false;
  const inspected = inspectHeaderExtensions(value.inputSchema);
  if (inspected.error) return false;
  return value.description === undefined || typeof value.description === "string";
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const hasB = index + 1 < bytes.length;
    const hasC = index + 2 < bytes.length;
    const b = hasB ? bytes[index + 1] : 0;
    const c = hasC ? bytes[index + 2] : 0;
    output += alphabet[a >> 2];
    output += alphabet[((a & 3) << 4) | (b >> 4)];
    output += hasB ? alphabet[((b & 15) << 2) | (c >> 6)] : "=";
    output += hasC ? alphabet[c & 63] : "=";
  }
  return output;
}

export function encodeMcpHeaderValue(value: string): string {
  const unsafe =
    !/^[\x20-\x7E\t]*$/.test(value) ||
    /^\s|\s$/.test(value) ||
    (value.startsWith("=?base64?") && value.endsWith("?="));
  return unsafe ? `=?base64?${encodeBase64Utf8(value)}?=` : value;
}

function getOwnPath(value: unknown, path: string[]): unknown {
  let current: unknown = value;
  for (const segment of path) {
    if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, segment))
      return undefined;
    current = current[segment];
  }
  return current;
}

export function getMcpParameterHeaders(tool: McpTool, args: JsonRecord): Record<string, string> {
  const inspected = inspectHeaderExtensions(tool.inputSchema);
  if (inspected.error) throw new McpClientError(`工具 schema 不合法：${inspected.error}`);
  const result: Record<string, string> = {};
  for (const descriptor of inspected.descriptors) {
    const value = getOwnPath(args, descriptor.path);
    if (value === undefined || value === null) continue;
    let text: string;
    if (descriptor.valueType === "string" && typeof value === "string") text = value;
    else if (
      descriptor.valueType === "integer" &&
      typeof value === "number" &&
      Number.isSafeInteger(value)
    )
      text = String(value);
    else if (descriptor.valueType === "boolean" && typeof value === "boolean")
      text = value ? "true" : "false";
    else
      throw new McpClientError(
        `参数 ${descriptor.path.join(".")} 与 x-mcp-header schema 类型不匹配。`,
      );
    result[`Mcp-Param-${descriptor.headerName}`] = encodeMcpHeaderValue(text);
  }
  return result;
}

function parseSseMessages(text: string): unknown[] {
  const messages: unknown[] = [];
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data || data === "[DONE]") continue;
    try {
      messages.push(JSON.parse(data) as unknown);
    } catch {
      throw new McpClientError("Bridge 返回无法解析的 SSE 数据。");
    }
  }
  return messages;
}

function parseResponsePayload(text: string, contentType: string): unknown[] {
  if (!text.trim()) return [];
  if (
    contentType.toLowerCase().includes("text/event-stream") ||
    /^\s*(?:id|event|data):/m.test(text)
  ) {
    return parseSseMessages(text);
  }
  try {
    return [JSON.parse(text) as unknown];
  } catch {
    throw new McpClientError("Bridge 返回的响应既不是 JSON，也不是有效 SSE。");
  }
}

function supportedVersionsFrom(value: unknown): string[] | undefined {
  if (!isRecord(value) || !isRecord(value.error) || !isRecord(value.error.data)) return undefined;
  const supported = value.error.data.supported;
  return Array.isArray(supported) && supported.every((version) => typeof version === "string")
    ? supported
    : undefined;
}

function getRpcError(value: unknown): { message: string; code?: number } | undefined {
  if (!isRecord(value) || !isRecord(value.error)) return undefined;
  return {
    message: typeof value.error.message === "string" ? value.error.message : "MCP JSON-RPC error",
    code: typeof value.error.code === "number" ? value.error.code : undefined,
  };
}

function findRpcMessage(messages: unknown[], id?: number): JsonRecord | undefined {
  for (const value of messages) {
    if (!isRecord(value)) continue;
    if (id === undefined || value.id === id) return value;
  }
  return undefined;
}

function legacyEnvelope(method: string, params: JsonRecord, id: number): JsonRecord {
  return { jsonrpc: "2.0", id, method, params };
}

function getToolList(result: unknown): McpTool[] {
  if (!isRecord(result) || !Array.isArray(result.tools)) {
    throw new McpClientError("Bridge 的 tools/list 响应缺少 tools 数组。");
  }
  const tools: McpTool[] = [];
  for (const candidate of result.tools) {
    if (!validateToolDefinition(candidate)) {
      const name =
        isRecord(candidate) && typeof candidate.name === "string" ? candidate.name : "(unknown)";
      console.warn(
        `MCP tool excluded because its definition or x-mcp-header schema is invalid: ${name}`,
      );
      continue;
    }
    tools.push(candidate);
  }
  return tools;
}

export class McpClient {
  readonly endpoint: string;
  private readonly bearerToken?: string;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;
  private requestId = 1;
  private legacySessionId?: string;
  private legacyProtocolVersion?: string;
  private legacyInitPromise?: Promise<void>;

  constructor(options: {
    endpoint: string;
    bearerToken?: string;
    timeoutMs?: number;
    fetcher?: typeof fetch;
  }) {
    this.endpoint = validateMcpEndpoint(options.endpoint);
    this.bearerToken = options.bearerToken?.trim() || undefined;
    this.timeoutMs = Math.max(1_000, Math.min(options.timeoutMs ?? 15_000, 60_000));
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
  }

  private nextId(): number {
    this.requestId += 1;
    return this.requestId;
  }

  private authHeaders(): Record<string, string> {
    return this.bearerToken ? { Authorization: `Bearer ${this.bearerToken}` } : {};
  }

  private async post(
    body: JsonRecord,
    headers: Record<string, string>,
    expectedId?: number,
    allowEmpty = false,
  ): Promise<{ result?: unknown; response: Response; message?: JsonRecord }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    let text: string;
    try {
      const doFetch = this.fetcher;
      response = await doFetch(this.endpoint, {
        method: "POST",
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          ...this.authHeaders(),
          ...headers,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      text = await response.text();
    } catch (error) {
      const timedOut = controller.signal.aborted;
      throw new McpClientError(
        timedOut
          ? "MCP Bridge 请求超时。"
          : `无法连接 MCP Bridge：${error instanceof Error ? error.message : "网络错误"}`,
      );
    } finally {
      clearTimeout(timer);
    }

    let messages: unknown[];
    try {
      messages = parseResponsePayload(text, response.headers.get("content-type") ?? "");
    } catch (error) {
      if (response.ok) throw error;
      messages = [];
    }
    const message = findRpcMessage(messages, expectedId);
    const errorInfo = message ? getRpcError(message) : undefined;
    const classifiedRpc =
      message && isRecord(message.error) ? classifyRpcErrorObject(message.error) : null;
    if (!response.ok) {
      const modernError = Boolean(errorInfo);
      const versions = message ? supportedVersionsFrom(message) : undefined;
      const authMessage = !errorInfo ? formatHttpAuthError(response.status, text) : null;
      throw new McpClientError(
        classifiedRpc?.message ??
          errorInfo?.message ??
          authMessage ??
          `MCP Bridge HTTP ${response.status}${text ? `: ${text.slice(0, 300)}` : ""}`,
        {
          status: response.status,
          rpcCode: errorInfo?.code,
          errorCode: classifiedRpc?.code ?? (authMessage ? "AUTH_FAILED" : undefined),
          retryAfterMs: classifiedRpc?.retryAfterMs,
          fingerprint: classifiedRpc?.fingerprint,
          supportedVersions: versions,
          legacyCompatible: !modernError && [400, 404, 405].includes(response.status),
        },
      );
    }
    if (errorInfo) {
      throw new McpClientError(classifiedRpc?.message ?? errorInfo.message, {
        status: response.status,
        rpcCode: errorInfo.code,
        errorCode: classifiedRpc?.code,
        retryAfterMs: classifiedRpc?.retryAfterMs,
        fingerprint: classifiedRpc?.fingerprint,
        supportedVersions: message ? supportedVersionsFrom(message) : undefined,
      });
    }
    if (allowEmpty && (response.status === 202 || !text.trim())) return { response };
    if (!message || !Object.prototype.hasOwnProperty.call(message, "result")) {
      throw new McpClientError("MCP Bridge 响应中缺少对应的 JSON-RPC result。");
    }
    return { result: message.result, response, message };
  }

  previewDiscovery(mode: ProtocolMode, protocolVersion = CURRENT_MCP_PROTOCOL): McpRequestPreview {
    const hiddenAuth: Record<string, string> = this.bearerToken
      ? { Authorization: "Bearer [已配置，隐藏]" }
      : {};
    if (mode === "modern") {
      const body = buildModernRequest("tools/list", {}, protocolVersion, this.requestId + 1);
      return {
        endpoint: this.endpoint,
        operation: "tools/list",
        parameterJson: "{}",
        headers: {
          ...hiddenAuth,
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": protocolVersion,
          "Mcp-Method": "tools/list",
        },
        requestBodies: [{ title: "POST tools/list", body: JSON.stringify(body, null, 2) }],
      };
    }
    const initialize = legacyEnvelope(
      "initialize",
      {
        protocolVersion: LEGACY_MCP_PROTOCOL,
        capabilities: {},
        clientInfo: CLIENT_INFO,
      },
      this.requestId + 1,
    );
    const initialized = { jsonrpc: "2.0", method: "notifications/initialized" };
    const list = legacyEnvelope("tools/list", {}, this.requestId + 2);
    return {
      endpoint: this.endpoint,
      operation: "legacy initialize → tools/list",
      parameterJson: "{}",
      headers: {
        ...hiddenAuth,
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "(initialize 后按协商版本发送)",
        "MCP-Session-Id": "(若服务端返回则后续请求携带)",
      },
      requestBodies: [
        {
          title: "1. initialize（不带版本/会话 header）",
          body: JSON.stringify(initialize, null, 2),
        },
        {
          title: "2. notifications/initialized（initialize 成功后）",
          body: JSON.stringify(initialized, null, 2),
        },
        {
          title: "3. tools/list（使用协商版本及可选 session ID）",
          body: JSON.stringify(list, null, 2),
        },
      ],
    };
  }

  async listTools(mode: ProtocolMode, protocolVersion = CURRENT_MCP_PROTOCOL): Promise<McpTool[]> {
    if (mode === "legacy") {
      const response = await this.postLegacyWithRetry("tools/list", {});
      return getToolList(response.result);
    }

    const id = this.nextId();
    const body = buildModernRequest("tools/list", {}, protocolVersion, id);
    const response = await this.post(
      body,
      {
        "MCP-Protocol-Version": protocolVersion,
        "Mcp-Method": "tools/list",
      },
      id,
    );
    return getToolList(response.result);
  }

  private resetLegacySession(): void {
    this.legacySessionId = undefined;
    this.legacyProtocolVersion = undefined;
    this.legacyInitPromise = undefined;
  }

  private async postLegacyWithRetry(
    method: string,
    params: JsonRecord,
  ): Promise<{ result?: unknown; response: Response; message?: JsonRecord }> {
    const run = async () => {
      await this.initializeLegacy();
      const id = this.nextId();
      const headers: Record<string, string> = {
        "MCP-Protocol-Version": this.legacyProtocolVersion!,
      };
      if (this.legacySessionId) headers["MCP-Session-Id"] = this.legacySessionId;
      return this.post(legacyEnvelope(method, params, id), headers, id);
    };
    try {
      return await run();
    } catch (error) {
      if (error instanceof McpClientError && error.status === 404 && this.legacyProtocolVersion) {
        this.resetLegacySession();
        return await run();
      }
      throw error;
    }
  }

  private async initializeLegacy(): Promise<void> {
    if (this.legacyProtocolVersion) return;
    if (this.legacyInitPromise) return this.legacyInitPromise;
    const promise = (async () => {
      const id = this.nextId();
      const body = legacyEnvelope(
        "initialize",
        {
          protocolVersion: LEGACY_MCP_PROTOCOL,
          capabilities: {},
          clientInfo: CLIENT_INFO,
        },
        id,
      );
      const response = await this.post(body, {}, id);
      if (!isRecord(response.result) || typeof response.result.protocolVersion !== "string") {
        throw new McpClientError("Legacy initialize 响应缺少协商的 protocolVersion。");
      }
      const selected = response.result.protocolVersion;
      if (!LEGACY_VERSIONS.has(selected)) {
        throw new McpClientError(`Bridge 协商了尚未支持的旧协议版本 ${selected}。`);
      }
      const sessionId = response.response.headers.get("mcp-session-id") ?? undefined;
      const notificationHeaders: Record<string, string> = {
        "MCP-Protocol-Version": selected,
      };
      if (sessionId) notificationHeaders["MCP-Session-Id"] = sessionId;
      await this.post(
        { jsonrpc: "2.0", method: "notifications/initialized" },
        notificationHeaders,
        undefined,
        true,
      );
      this.legacyProtocolVersion = selected;
      this.legacySessionId = sessionId;
    })();
    this.legacyInitPromise = promise;
    try {
      await promise;
    } finally {
      if (this.legacyInitPromise === promise) {
        this.legacyInitPromise = undefined;
      }
    }
  }

  previewToolCall(
    tool: McpTool,
    args: JsonRecord,
    mode: ProtocolMode,
    protocolVersion = CURRENT_MCP_PROTOCOL,
  ): McpRequestPreview {
    const id = this.requestId + 1;
    const headers: Record<string, string> = {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(this.bearerToken ? { Authorization: "Bearer [已配置，隐藏]" } : {}),
    };
    const body =
      mode === "modern"
        ? buildModernRequest(
            "tools/call",
            { name: tool.name, arguments: args },
            protocolVersion,
            id,
          )
        : legacyEnvelope("tools/call", { name: tool.name, arguments: args }, id);
    if (mode === "modern") {
      headers["MCP-Protocol-Version"] = protocolVersion;
      headers["Mcp-Method"] = "tools/call";
      headers["Mcp-Name"] = encodeMcpHeaderValue(tool.name);
      Object.assign(headers, getMcpParameterHeaders(tool, args));
    } else {
      if (!this.legacyProtocolVersion)
        throw new McpClientError("旧版 Bridge 尚未通过初始化流程，请先确认并发现工具。");
      headers["MCP-Protocol-Version"] = this.legacyProtocolVersion;
      if (this.legacySessionId) headers["MCP-Session-Id"] = this.legacySessionId;
    }
    return {
      endpoint: this.endpoint,
      operation: "tools/call",
      toolName: tool.name,
      parameterJson: JSON.stringify(args, null, 2),
      headers,
      requestBodies: [{ title: "POST tools/call", body: JSON.stringify(body, null, 2) }],
    };
  }

  async callTool(
    tool: McpTool,
    args: JsonRecord,
    mode: ProtocolMode,
    protocolVersion = CURRENT_MCP_PROTOCOL,
  ): Promise<McpResult> {
    if (mode === "legacy") {
      if (!this.legacyProtocolVersion)
        throw new McpClientError("Legacy session 尚未初始化；请先通过确认流程发现工具。");
      const response = await this.postLegacyWithRetry("tools/call", {
        name: tool.name,
        arguments: args,
      });
      if (!isRecord(response.result)) throw new McpClientError("MCP tools/call result 不是对象。");
      return response.result;
    }
    const id = this.nextId();
    const headers: Record<string, string> = {
      "MCP-Protocol-Version": protocolVersion,
      "Mcp-Method": "tools/call",
      "Mcp-Name": encodeMcpHeaderValue(tool.name),
      ...getMcpParameterHeaders(tool, args),
    };
    const body = buildModernRequest(
      "tools/call",
      { name: tool.name, arguments: args },
      protocolVersion,
      id,
    );
    const response = await this.post(body, headers, id);
    if (!isRecord(response.result)) throw new McpClientError("MCP tools/call result 不是对象。");
    return response.result;
  }
}

export type TransportSecurityInfo = {
  normalizedEndpoint: string;
  isHttp: boolean;
  hasBearerToken: boolean;
  requiresExplicitAck: boolean;
  connectionKey: string;
  warningMessage?: string;
};

export function getTransportSecurityInfo(
  endpoint: string,
  bearerToken?: string,
): TransportSecurityInfo {
  const normalizedEndpoint = validateMcpEndpoint(endpoint);
  const parsed = new URL(normalizedEndpoint);
  const isHttp = parsed.protocol === "http:";
  const hasBearerToken = Boolean(bearerToken?.trim());
  const connectionKey = `${normalizedEndpoint}|${hasBearerToken ? "token" : "no-token"}`;
  if (!isHttp) {
    return {
      normalizedEndpoint,
      isHttp: false,
      hasBearerToken,
      requiresExplicitAck: false,
      connectionKey,
    };
  }
  const warningMessage = hasBearerToken
    ? "当前使用 HTTP 明文传输且配置了 Bearer Token，凭证会以明文发送，存在窃听风险。请仅在可信本机或隔离局域网中使用。"
    : "当前使用 HTTP 明文连接（推荐使用 HTTPS），请求与响应内容未经过传输层加密。请仅在可信本机或隔离局域网中使用。";
  return {
    normalizedEndpoint,
    isHttp: true,
    hasBearerToken,
    requiresExplicitAck: true,
    connectionKey,
    warningMessage,
  };
}

export function isScriptExecutionTool(toolName: string): boolean {
  return /(?:script.*(?:run|exec|execute)|(?:run|exec|execute).*script)/i.test(toolName);
}

export function isWriteLikeTool(toolName: string): boolean {
  return /(?:write|save|delete|remove|update|create|move|install|run|exec|execute|send|tap|click|swipe)/i.test(
    toolName,
  );
}

function findStringByKey(value: unknown, keyPattern: RegExp): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findStringByKey(item, keyPattern);
      if (found) return found;
    }
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  for (const [key, child] of Object.entries(value)) {
    if (keyPattern.test(key) && typeof child === "string" && child.trim()) return child;
  }
  for (const child of Object.values(value)) {
    const found = findStringByKey(child, keyPattern);
    if (found) return found;
  }
  return undefined;
}

export function getScriptExecutionDetails(args: JsonRecord): { path?: string; script?: string } {
  return {
    path: findStringByKey(args, /^(?:path|file|filepath|file_path|targetpath|target_path|uri)$/i),
    script: findStringByKey(args, /^(?:script|scripttext|script_text|code|source|content)$/i),
  };
}

export function findRunnableScriptTool(tools: McpTool[]): McpTool | null {
  const candidates = tools.filter((tool) => isScriptExecutionTool(tool.name));
  if (!candidates.length) return null;

  const isFileTool = (name: string) => /file|path/i.test(name);
  const directPreferred = candidates.find(
    (tool) =>
      !isFileTool(tool.name) &&
      /^(?:script_run|run_script|exec_script|execute_script|script_exec)$/i.test(tool.name),
  );
  if (directPreferred) return directPreferred;

  const anyDirect = candidates.find((tool) => !isFileTool(tool.name));
  if (anyDirect) return anyDirect;

  const filePreferred = candidates.find((tool) =>
    /^(?:script_run_file|run_script_file)$/i.test(tool.name),
  );
  return filePreferred ?? candidates[0] ?? null;
}

function sanitizePreviewScriptFilename(filename?: string): string {
  const base = (filename ?? "studio-preview.js")
    .trim()
    .replace(/.*[\\/]/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!base || base === ".js") return "studio-preview.js";
  return base.toLowerCase().endsWith(".js") ? base : `${base}.js`;
}

function findSchemaPropertyKey(
  properties: Record<string, unknown>,
  preferredPatterns: readonly RegExp[],
): string | undefined {
  const keys = Object.keys(properties);
  for (const pattern of preferredPatterns) {
    const matched = keys.find((key) => pattern.test(key));
    if (matched) return matched;
  }
  return undefined;
}

const SCRIPT_BODY_KEY_PATTERNS = [
  /^script$/i,
  /^code$/i,
  /^script_text$/i,
  /^scripttext$/i,
  /^content$/i,
  /^source$/i,
] as const;

const SCRIPT_PATH_KEY_PATTERNS = [
  /^path$/i,
  /^file_path$/i,
  /^filepath$/i,
  /^file$/i,
  /^target_path$/i,
  /^targetpath$/i,
  /^uri$/i,
] as const;

export function buildScriptRunArguments(
  tool: McpTool,
  code: string,
  filename?: string,
): Record<string, unknown> {
  const schema = isRecord(tool.inputSchema) ? tool.inputSchema : {};
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((item): item is string => typeof item === "string")
    : [];

  const result: Record<string, unknown> = {};

  for (const reqKey of required) {
    const field = properties[reqKey];
    if (isRecord(field) && field.default !== undefined) {
      result[reqKey] = field.default;
    }
  }

  const fileTool = /file|path/i.test(tool.name);
  const codeKey =
    findSchemaPropertyKey(properties, SCRIPT_BODY_KEY_PATTERNS) ?? (fileTool ? "script" : "code");
  const pathKey =
    findSchemaPropertyKey(properties, SCRIPT_PATH_KEY_PATTERNS) ?? (fileTool ? "path" : undefined);

  result[codeKey] = code;
  if (pathKey) {
    const safeName = sanitizePreviewScriptFilename(filename);
    result[pathKey] = `/sdcard/脚本/studio-preview/${safeName}`;
  }

  return result;
}

export type SimpleSchemaFieldType = "string" | "number" | "integer" | "boolean" | "enum";

export type SimpleSchemaField = {
  name: string;
  type: SimpleSchemaFieldType;
  description?: string;
  required: boolean;
  defaultValue?: string | number | boolean;
  enumValues?: (string | number | boolean)[];
};

export type SimpleSchemaAnalysis = {
  fields: SimpleSchemaField[];
  hasComplexFields: boolean;
};

function isScalar(value: unknown): value is string | number | boolean {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function resolveSimpleFieldType(rawType: unknown): Exclude<SimpleSchemaFieldType, "enum"> | null {
  if (typeof rawType === "string") {
    if (
      rawType === "string" ||
      rawType === "number" ||
      rawType === "integer" ||
      rawType === "boolean"
    ) {
      return rawType;
    }
    return null;
  }
  if (Array.isArray(rawType)) {
    const nonNull = rawType.filter((item) => item !== "null");
    if (nonNull.length === 1) return resolveSimpleFieldType(nonNull[0]);
  }
  return null;
}

export function extractSimpleSchemaFields(tool: McpTool): SimpleSchemaAnalysis {
  const schema = isRecord(tool.inputSchema) ? tool.inputSchema : {};
  let hasComplexFields = false;

  if (
    (schema.type !== undefined && schema.type !== "object") ||
    Array.isArray(schema.oneOf) ||
    Array.isArray(schema.anyOf) ||
    Array.isArray(schema.allOf)
  ) {
    hasComplexFields = true;
  }

  const properties = isRecord(schema.properties) ? schema.properties : {};
  const requiredSet = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === "string")
      : [],
  );

  const fields: SimpleSchemaField[] = [];
  for (const [name, rawField] of Object.entries(properties)) {
    if (!isRecord(rawField)) {
      hasComplexFields = true;
      continue;
    }

    const description =
      typeof rawField.description === "string" && rawField.description.trim()
        ? rawField.description.trim()
        : undefined;
    const required = requiredSet.has(name);

    if (Array.isArray(rawField.enum) && rawField.enum.length > 0) {
      if (rawField.enum.every(isScalar)) {
        const enumValues = rawField.enum as (string | number | boolean)[];
        fields.push({
          name,
          type: "enum",
          description,
          required,
          enumValues,
          defaultValue: isScalar(rawField.default) ? rawField.default : undefined,
        });
      } else {
        hasComplexFields = true;
      }
      continue;
    }

    if (
      Array.isArray(rawField.oneOf) ||
      Array.isArray(rawField.anyOf) ||
      Array.isArray(rawField.allOf)
    ) {
      hasComplexFields = true;
      continue;
    }

    const resolvedType = resolveSimpleFieldType(rawField.type);
    if (!resolvedType) {
      hasComplexFields = true;
      continue;
    }

    const defaultValue =
      isScalar(rawField.default) &&
      ((resolvedType === "string" && typeof rawField.default === "string") ||
        ((resolvedType === "number" || resolvedType === "integer") &&
          typeof rawField.default === "number") ||
        (resolvedType === "boolean" && typeof rawField.default === "boolean"))
        ? rawField.default
        : undefined;

    fields.push({
      name,
      type: resolvedType,
      description,
      required,
      defaultValue,
    });
  }

  return { fields, hasComplexFields };
}

export type PreparedToolAction = {
  preview: McpRequestPreview;
  tool: McpTool;
  args: JsonRecord;
  confirm: () => Promise<McpResult>;
  cancel: () => void;
};

export function prepareToolAction(
  client: McpClient,
  tool: McpTool,
  args: JsonRecord,
  mode: ProtocolMode,
  protocolVersion = CURRENT_MCP_PROTOCOL,
): PreparedToolAction {
  const snapshot = JSON.parse(JSON.stringify(args)) as JsonRecord;
  const preview = client.previewToolCall(tool, snapshot, mode, protocolVersion);
  if (isScriptExecutionTool(tool.name)) {
    const details = getScriptExecutionDetails(snapshot);
    if (!details.path || !details.script) {
      throw new McpClientError(
        "脚本运行工具必须在调用参数中包含目标路径和完整脚本文本；缺少任一项时不允许调用。",
      );
    }
  }
  let state: "pending" | "confirmed" | "cancelled" = "pending";
  return {
    preview,
    tool,
    args: snapshot,
    confirm: async () => {
      if (state !== "pending")
        throw new McpClientError("此 MCP 确认已使用或取消，请重新发起调用。");
      state = "confirmed";
      return client.callTool(tool, snapshot, mode, protocolVersion);
    },
    cancel: () => {
      if (state === "pending") state = "cancelled";
    },
  };
}
