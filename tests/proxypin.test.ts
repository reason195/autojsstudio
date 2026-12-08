import { describe, expect, it } from "vitest";
import {
  extractFlows,
  extractHistories,
  findProxypinTool,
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
});
