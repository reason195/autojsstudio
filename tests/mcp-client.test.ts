import { describe, expect, it, vi } from "vitest";
import {
  CURRENT_MCP_PROTOCOL,
  LEGACY_MCP_PROTOCOL,
  McpClient,
  encodeMcpHeaderValue,
  getMcpParameterHeaders,
  getTransportSecurityInfo,
  prepareToolAction,
  validateMcpEndpoint,
  type McpTool,
} from "../lib/mcp/client";

const tool: McpTool = {
  name: "device_write",
  description: "write a file",
  inputSchema: { type: "object", properties: { path: { type: "string" } } },
};

function response(body: unknown, init?: ResponseInit): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...(init?.headers as Record<string, string> | undefined) },
    ...init,
  });
}

describe("MCP client confirmation and transports", () => {
  it("sends modern protocol headers, metadata, and parses JSON tools/list", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      response({ jsonrpc: "2.0", id: 2, result: { tools: [tool] } }),
    );
    const client = new McpClient({ endpoint: "https://bridge.example/mcp", fetcher });
    await expect(client.listTools("modern")).resolves.toEqual([tool]);
    const init = fetcher.mock.calls[0]?.[1];
    const headers = init?.headers as Record<string, string>;
    const body = JSON.parse(String(init?.body));
    expect(headers["MCP-Protocol-Version"]).toBe(CURRENT_MCP_PROTOCOL);
    expect(headers["Mcp-Method"]).toBe("tools/list");
    expect(body.params._meta["io.modelcontextprotocol/protocolVersion"]).toBe(CURRENT_MCP_PROTOCOL);
    expect(body.params._meta["io.modelcontextprotocol/clientInfo"].name).toBe("AutoJs6MobileStudio");
  });

  it("parses SSE JSON-RPC responses", async () => {
    const payload = `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: [tool] } })}\n\n`;
    const fetcher = vi.fn(async () => new Response(payload, { headers: { "content-type": "text/event-stream" } }));
    const client = new McpClient({ endpoint: "https://bridge.example/mcp", fetcher });
    await expect(client.listTools("modern")).resolves.toEqual([tool]);
  });

  it("initializes the explicitly selected legacy session and sends negotiated session headers", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      if (request.method === "initialize") {
        return response({ jsonrpc: "2.0", id: request.id, result: { protocolVersion: LEGACY_MCP_PROTOCOL, capabilities: {}, serverInfo: { name: "mock", version: "1" } } }, { headers: { "MCP-Session-Id": "session-1" } });
      }
      if (request.method === "notifications/initialized") return new Response(null, { status: 202 });
      return response({ jsonrpc: "2.0", id: request.id, result: { tools: [tool] } });
    });
    const client = new McpClient({ endpoint: "https://bridge.example/mcp", fetcher });
    await expect(client.listTools("legacy")).resolves.toEqual([tool]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    const third = fetcher.mock.calls[2]?.[1];
    expect((third?.headers as Record<string, string>)["MCP-Protocol-Version"]).toBe(LEGACY_MCP_PROTOCOL);
    expect((third?.headers as Record<string, string>)["MCP-Session-Id"]).toBe("session-1");
    expect(JSON.parse(String(third?.body)).id).toBe(3);
  });

  it("does not send a tool request until the per-call confirmation is used; cancel is final", async () => {
    const fetcher = vi.fn(async () => response({ jsonrpc: "2.0", id: 3, result: { content: [] } }));
    const client = new McpClient({ endpoint: "https://bridge.example/mcp", fetcher });
    const action = prepareToolAction(client, tool, { path: "/tmp/demo.txt" }, "modern");
    expect(fetcher).not.toHaveBeenCalled();
    expect(action.preview.toolName).toBe("device_write");
    action.cancel();
    await expect(action.confirm()).rejects.toThrow(/已使用或取消/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("requires a complete path and script body for script execution tools", () => {
    const runTool: McpTool = { ...tool, name: "script_run_file" };
    const fetcher = vi.fn();
    const client = new McpClient({ endpoint: "https://bridge.example/mcp", fetcher });
    expect(() => prepareToolAction(client, runTool, { path: "/tmp/a.js" }, "modern")).toThrow(/完整脚本文本/);
    expect(fetcher).not.toHaveBeenCalled();
    const action = prepareToolAction(client, runTool, { path: "/tmp/a.js", script: "toast('ok')" }, "modern");
    expect(action.preview.parameterJson).toContain("toast('ok')");
    expect(action.preview.parameterJson).toContain("/tmp/a.js");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("mirrors x-mcp-header safely and sends exactly after explicit confirmation", async () => {
    const headerTool: McpTool = {
      name: "set_label",
      inputSchema: {
        type: "object",
        properties: { label: { type: "string", "x-mcp-header": "User-Label" } },
      },
    };
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      return response({ jsonrpc: "2.0", id: request.id, result: { ok: true } });
    });
    const client = new McpClient({ endpoint: "https://bridge.example/mcp", fetcher });
    expect(encodeMcpHeaderValue("中文")).toBe("=?base64?5Lit5paH?=");
    expect(getMcpParameterHeaders(headerTool, { label: "中文" })["Mcp-Param-User-Label"]).toBe("=?base64?5Lit5paH?=");
    const action = prepareToolAction(client, headerTool, { label: "中文" }, "modern");
    expect(fetcher).not.toHaveBeenCalled();
    await expect(action.confirm()).resolves.toEqual({ ok: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const headers = fetcher.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers["Mcp-Method"]).toBe("tools/call");
    expect(headers["Mcp-Name"]).toBe("set_label");
    expect(headers["Mcp-Param-User-Label"]).toBe("=?base64?5Lit5paH?=");
  });
});

describe("phase 1 AutoJs6 Bridge contract fixture", () => {
  const autoJsTools: McpTool[] = [
    {
      name: "device_info",
      description: "Read AutoJs6 device and plugin status",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "script_run_file",
      description: "Run a script through the confirmed AutoJs6 host",
      inputSchema: {
        type: "object",
        required: ["path", "script"],
        properties: {
          path: { type: "string" },
          script: { type: "string" },
        },
      },
    },
  ];

  it("normalizes an endpoint and rejects embedded credentials or URL fragments", () => {
    expect(validateMcpEndpoint("  https://phone.example/mcp/  ")).toBe("https://phone.example/mcp");
    expect(() => validateMcpEndpoint("ftp://phone.example/mcp")).toThrow();
    expect(() => validateMcpEndpoint("https://user:secret@phone.example/mcp")).toThrow();
    expect(() => validateMcpEndpoint("https://phone.example/mcp#token")).toThrow();
  });

  it("flags insecure HTTP endpoints and plaintext bearer tokens for explicit confirmation", () => {
    const httpsInfo = getTransportSecurityInfo("https://phone.example/mcp", "secret");
    expect(httpsInfo.isHttp).toBe(false);
    expect(httpsInfo.requiresExplicitAck).toBe(false);

    const httpNoToken = getTransportSecurityInfo("http://192.168.1.20:3001/mcp", "");
    expect(httpNoToken.isHttp).toBe(true);
    expect(httpNoToken.hasBearerToken).toBe(false);
    expect(httpNoToken.requiresExplicitAck).toBe(true);
    expect(httpNoToken.warningMessage).toContain("HTTP 明文连接");

    const httpWithToken = getTransportSecurityInfo("http://192.168.1.20:3001/mcp", "secret-token");
    expect(httpWithToken.isHttp).toBe(true);
    expect(httpWithToken.hasBearerToken).toBe(true);
    expect(httpWithToken.requiresExplicitAck).toBe(true);
    expect(httpWithToken.warningMessage).toContain("Bearer token");
    expect(httpWithToken.connectionKey).not.toBe(httpNoToken.connectionKey);
  });

  it("keeps discovery preview inert and redacts a configured bearer token", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      return response({ jsonrpc: "2.0", id: request.id, result: { tools: autoJsTools } });
    });
    const client = new McpClient({
      endpoint: "https://phone.example/mcp",
      bearerToken: "fixture-secret",
      fetcher,
    });

    const preview = client.previewDiscovery("modern");
    expect(preview.endpoint).toBe("https://phone.example/mcp");
    expect(preview.operation).toBe("tools/list");
    expect(preview.headers.Authorization).toBe("Bearer [已配置，隐藏]");
    expect(JSON.stringify(preview)).not.toContain("fixture-secret");
    expect(fetcher).not.toHaveBeenCalled();

    await expect(client.listTools("modern")).resolves.toEqual(autoJsTools);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const requestHeaders = fetcher.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(requestHeaders.Authorization).toBe("Bearer fixture-secret");
  });

  it("previews the discovered script path and full body, then runs only after one confirmation", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      const result = request.method === "tools/list"
        ? { tools: autoJsTools }
        : { content: [{ type: "text", text: "fixture completed" }] };
      return response({ jsonrpc: "2.0", id: request.id, result });
    });
    const client = new McpClient({ endpoint: "https://phone.example/mcp", fetcher });
    const discovered = await client.listTools("modern");
    const runTool = discovered.find((candidate) => candidate.name === "script_run_file");
    expect(runTool).toBeDefined();

    const args = {
      path: "/Documents/AutoJsStudio/bridge-smoke.js",
      script: "log('fixture only');",
    };
    const cancelled = prepareToolAction(client, runTool!, args, "modern");
    expect(cancelled.preview.endpoint).toBe("https://phone.example/mcp");
    expect(cancelled.preview.toolName).toBe("script_run_file");
    expect(cancelled.preview.parameterJson).toContain(args.path);
    expect(cancelled.preview.parameterJson).toContain(args.script);
    expect(fetcher).toHaveBeenCalledTimes(1);
    cancelled.cancel();
    await expect(cancelled.confirm()).rejects.toThrow(/已使用或取消/);
    expect(fetcher).toHaveBeenCalledTimes(1);

    const confirmed = prepareToolAction(client, runTool!, args, "modern");
    await expect(confirmed.confirm()).resolves.toEqual({ content: [{ type: "text", text: "fixture completed" }] });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const runRequest = JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body));
    expect(runRequest.params.arguments).toEqual(args);
  });
});
