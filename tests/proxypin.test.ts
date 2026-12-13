import { describe, expect, it, vi } from "vitest";
import {
  buildAutoJsHttpRequestBlock,
  extractFlows,
  extractHistories,
  findProxypinTool,
  generateAutoJsHttpSnippet,
  inspectResponseBusinessError,
  isProxypinSession,
  JD_DEFAULT_TRAFFIC_KEYWORDS,
  parseMcpResult,
  summarizeTrafficWindow,
} from "../lib/mcp/proxypin";
import type { McpTool } from "../lib/mcp/client";
import type { McpSession } from "../lib/mcp/session";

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
    expect(parseMcpResult({ content: [{ type: "text", text: '{"ok":true}' }] })).toEqual({
      ok: true,
    });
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
    expect(snippet).toContain('"Authorization": "REDACTED_CREDENTIAL"');
    expect(snippet).toContain('"Cookie": "REDACTED_CREDENTIAL"');
    expect(snippet).toContain('"X-Api-Key": "REDACTED_CREDENTIAL"');
    expect(snippet).toContain("已自动脱敏");
    expect(snippet).toContain("JSON.stringify(");
    expect(snippet).not.toContain("super-secret-jwt-value");
    expect(snippet).not.toContain("sensitive-cookie-value");
    expect(snippet).not.toContain("secret-api-key");
    expect(snippet).not.toContain('"Host"');
    expect(snippet).not.toContain('"Content-Length"');

    // OkHttp strictly rejects non-ASCII characters in HTTP header values.
    const headersBlock = snippet.match(/headers:\s*\{([\s\S]*?)\n\s*\},/)?.[1] ?? "";
    expect(headersBlock).not.toBe("");
    for (const line of headersBlock.split("\n")) {
      const m = line.match(/^\s*"[^"]+":\s*"([^"]*)"/);
      if (m) {
        expect(m[1]).toMatch(/^[\x20-\x7E]+$/);
      }
    }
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

  it("builds a rawJs http.request block with [TAP:httpRequest] header and redacted secrets", () => {
    const block = buildAutoJsHttpRequestBlock({
      method: "POST",
      url: "https://api.example.com/do?token=secret123&page=1",
      headers: { Authorization: "Bearer abc", "Content-Type": "application/json" },
      body: { sign: "xyz", action: "checkin" },
    });
    expect(block.type).toBe("rawJs");
    const code = String(block.params.code ?? "");
    expect(code).toContain("// [TAP:httpRequest] POST https://api.example.com/do");
    expect(code).toContain("token=REDACTED");
    expect(code).not.toContain("secret123");
    expect(code).not.toContain("Bearer abc");
    expect(code).not.toContain('"xyz"');
  });

  it("inspects HTTP >= 400, business error codes, and JD risk responses", () => {
    expect(inspectResponseBusinessError('{"code":0,"msg":"ok"}', 200)).toBeNull();
    expect(inspectResponseBusinessError('{"code":"200","data":{}}', 200)).toBeNull();

    const risk = inspectResponseBusinessError(
      '{"traceId":"11272794","code":3004,"msg":"活动太火爆，请稍后再试！"}',
      200,
    );
    expect(risk).toMatchObject({
      bizCode: 3004,
      kind: "risk_keyword",
    });
    expect(risk?.message).toContain("活动太火爆");

    const bizErr = inspectResponseBusinessError('{"errCode":5001,"errMsg":"参数无效"}', 200);
    expect(bizErr).toMatchObject({
      bizCode: 5001,
      kind: "biz_code",
      message: "参数无效",
    });

    const httpErr = inspectResponseBusinessError("", 502);
    expect(httpErr).toMatchObject({ httpStatus: 502, kind: "http" });
  });

  it("summarizes a ProxyPin traffic window across arbitrary apps and JD keyword presets", async () => {
    const sinceIso = "2026-12-13T08:00:00.000Z";
    const callTool = vi.fn(async (t: McpTool, args: Record<string, unknown>) => {
      if (t.name === "list_flows") {
        expect(args.since_ms).toBe(Date.parse(sinceIso));
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                flows: [
                  {
                    id: "old",
                    method: "GET",
                    url: "https://api.other.com/old",
                    status: 200,
                    time: "2026-12-13T07:59:00.000Z",
                  },
                  {
                    id: "f1",
                    method: "POST",
                    url: "https://api.m.jd.com/client.action?functionId=common_task_list",
                    host: "api.m.jd.com",
                    status: 200,
                    time: "2026-12-13T08:01:00.000Z",
                  },
                  {
                    id: "f2",
                    method: "POST",
                    url: "https://api.m.jd.com/api?functionId=jxzy_active_querySign",
                    host: "api.m.jd.com",
                    status: 200,
                    time: "2026-12-13T08:01:05.000Z",
                  },
                  {
                    id: "f3",
                    method: "GET",
                    url: "https://shop.otherapp.com/v1/profile",
                    host: "shop.otherapp.com",
                    status: 500,
                    time: "2026-12-13T08:01:10.000Z",
                  },
                  {
                    id: "f4",
                    method: "GET",
                    url: "https://img.example.com/banner.png",
                    host: "img.example.com",
                    status: 200,
                    time: "2026-12-13T08:01:12.000Z",
                  },
                ],
              }),
            },
          ],
        };
      }
      if (t.name === "get_flow_detail") {
        if (args.id === "f2") {
          return {
            structuredContent: {
              response: {
                body: JSON.stringify({ code: 3004, msg: "活动太火爆，请稍后再试！" }),
              },
            },
          };
        }
        return { structuredContent: { response: { body: JSON.stringify({ code: 0 }) } } };
      }
      return {};
    });

    const session: McpSession = {
      client: { callTool } as unknown as McpSession["client"],
      tools: [tool("list_flows"), tool("get_flow_detail")],
      mode: "modern",
      protocolVersion: "2026-07-28",
      endpoint: "http://127.0.0.1:9127/mcp",
    };

    // 全量（不传关键词）：忽略 old，包含 f1, f2, f3, f4
    const full = await summarizeTrafficWindow(session, sinceIso);
    expect(full.totalFlows).toBe(4);
    expect(full.matchedFlows).toBe(4);
    expect(full.businessFlows).toBe(3);
    expect(full.hosts[0]).toEqual({ host: "api.m.jd.com", count: 2 });
    expect(full.endpoints.some((e) => e.path.includes("functionId=common_task_list"))).toBe(true);
    expect(full.errors).toHaveLength(2);
    expect(full.errors.some((e) => e.bizCode === 3004)).toBe(true);
    expect(full.errors.some((e) => e.httpStatus === 500)).toBe(true);

    // 京东预设关键词过滤
    const jdOnly = await summarizeTrafficWindow(session, sinceIso, [
      ...JD_DEFAULT_TRAFFIC_KEYWORDS,
    ]);
    expect(jdOnly.totalFlows).toBe(4);
    expect(jdOnly.matchedFlows).toBe(2);
    expect(jdOnly.errors).toHaveLength(1);
    expect(jdOnly.errors[0].bizCode).toBe(3004);
  });

  it("wraps multiple httpRequest blocks in isolated ES5 IIFEs with try/catch without const collisions", () => {
    const b1 = buildAutoJsHttpRequestBlock({
      method: "GET",
      url: "https://api.m.jd.com/api?functionId=ping1",
    });
    const b2 = buildAutoJsHttpRequestBlock({
      method: "GET",
      url: "https://api.m.jd.com/api?functionId=ping2",
    });
    const combined = [String(b1.params.code), String(b2.params.code)].join("\n\n");
    expect(combined).not.toContain("const res =");
    expect(combined).toContain("var res = http.request(");
    expect(combined).toContain("(function () {");
    expect(combined).toContain("} catch (e) {");
    expect(() => new Function(combined)).not.toThrow();
  });
});
