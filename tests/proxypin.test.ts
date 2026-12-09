import { describe, expect, it } from "vitest";
import {
  extractFlows,
  extractHistories,
  findProxypinTool,
  generateAutoJsHttpSnippet,
  isProxypinSession,
  parseMcpResult,
} from "../lib/mcp/proxypin";
import type { McpTool } from "../lib/mcp/client";

const tool = (name: string): McpTool => ({ name, inputSchema: { type: "object" } });

describe("ProxyPin MCP helpers", () => {
  it("recognizes a ProxyPin session by port or tool surface", () => {
    expect(isProxypinSession("http://192.168.1.6:9127/mcp", [])).toBe(true);
    expect(isProxypinSession("http://192.168.1.6:9637/mcp", [tool("get_proxy_status")])).toBe(true);
    expect(isProxypinSession("http://192.168.1.6:9637/mcp", [tool("device_info")])).toBe(false);
  });

  it("finds documented ProxyPin tools", () => {
    expect(findProxypinTool([tool("list_flows")], "list_flows")?.name).toBe("list_flows");
    expect(findProxypinTool([tool("device_info")], "list_flows")).toBeUndefined();
  });

  it("parses MCP content text and structuredContent", () => {
    expect(
      parseMcpResult({ content: [{ type: "text", text: '{"ok":true}' }] }),
    ).toEqual({ ok: true });
    expect(parseMcpResult({ structuredContent: { ok: false } })).toEqual({ ok: false });
    expect(parseMcpResult({ content: [{ type: "text", text: "plain" }] })).toBe("plain");
  });

  it("extracts flows from nested MCP responses", () => {
    const payload = {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            flows: [
              { id: "1", method: "GET", url: "https://example.com/a", status: 200 },
              { id: "2", method: "POST", url: "https://example.com/b", status: 500 },
            ],
          }),
        },
      ],
    };
    const flows = extractFlows(payload);
    expect(flows).toHaveLength(2);
    expect(flows[0]).toMatchObject({ id: "1", method: "GET", status: "200" });
    expect(flows[1]).toMatchObject({ id: "2", method: "POST", status: "500" });
  });

  it("reads nested request/response fields", () => {
    const flows = extractFlows({
      structuredContent: {
        flows: [
          {
            id: "9",
            request: { method: "PUT", url: "https://example.com/x" },
            response: { statusCode: 201, contentType: "application/json" },
          },
        ],
      },
    });
    expect(flows[0]).toMatchObject({
      id: "9",
      method: "PUT",
      url: "https://example.com/x",
      status: "201",
    });
  });

  it("extracts history sessions", () => {
    const histories = extractHistories({
      structuredContent: {
        histories: [
          { id: "2026-12-08T10-00-00", name: "morning" },
          { id: "2026-12-08T11-00-00", name: "noon" },
        ],
      },
    });
    expect(histories.map((item) => item.id)).toEqual([
      "2026-12-08T10-00-00",
      "2026-12-08T11-00-00",
    ]);
    expect(histories[0].label).toBe("morning");
  });

  it("generates an AutoJs6 Rhino http.request snippet with sensitive headers redacted", () => {
    const snippet = generateAutoJsHttpSnippet({
      request: {
        method: "post",
        url: "https://api.example.com/v1/checkin",
        headers: {
          Host: "api.example.com",
          "Content-Length": "24",
          Authorization: "Bearer super-secret-jwt-value",
          Cookie: "sid=sensitive-cookie-value",
          "X-Api-Key": "secret-api-key",
          "User-Agent": "AutoJsTest/1.0",
          "Content-Type": "application/json",
        },
        body: '{"task":"daily","count":1}',
      },
    });

    expect(snippet).toContain('http.request("https://api.example.com/v1/checkin"');
    expect(snippet).toContain('method: "POST"');
    expect(snippet).toContain('"User-Agent": "AutoJsTest/1.0"');
    expect(snippet).toContain('"Authorization": "<请替换为有效凭证>"');
    expect(snippet).toContain('"Cookie": "<请替换为有效凭证>"');
    expect(snippet).toContain('"X-Api-Key": "<请替换为有效凭证>"');
    expect(snippet).toContain("已自动脱敏");
    expect(snippet).toContain("JSON.stringify(");
    expect(snippet).not.toContain("super-secret-jwt-value");
    expect(snippet).not.toContain("sensitive-cookie-value");
    expect(snippet).not.toContain("secret-api-key");
    expect(snippet).not.toContain('"Host"');
    expect(snippet).not.toContain('"Content-Length"');
  });

  it("handles GET requests without body and preserves form payloads safely", () => {
    const getSnippet = generateAutoJsHttpSnippet({
      method: "GET",
      url: "https://api.example.com/ping",
      headers: { Accept: "application/json" },
      body: "should-be-ignored",
    });
    expect(getSnippet).toContain('method: "GET"');
    expect(getSnippet).not.toContain("body:");

    const formSnippet = generateAutoJsHttpSnippet({
      method: "POST",
      url: "https://api.example.com/submit",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "a=1&b=hello",
    });
    expect(formSnippet).toContain('contentType: "application/x-www-form-urlencoded"');
    expect(formSnippet).toContain('body: "a=1&b=hello"');
  });
});
