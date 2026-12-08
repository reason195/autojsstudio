import { afterEach, describe, expect, it, vi } from "vitest";
import {
  runMcpAgent,
  toOpenAiTools,
  toolResultToText,
} from "../lib/autojs/mcp-agent";
import type { AgentEvent } from "../lib/autojs/mcp-agent";
import type { McpSession } from "../lib/mcp/session";
import type { McpTool } from "../lib/mcp/client";
import type { AiServiceProfile } from "../lib/autojs/ai-types";

const tool: McpTool = {
  name: "device_ping",
  description: "Ping the AutoJs6 MCP server",
  inputSchema: {
    type: "object",
    properties: {
      note: { type: "string", description: "optional note", "x-mcp-header": "X-Note" },
    },
    additionalProperties: false,
  },
};

const profile: AiServiceProfile = {
  id: "test",
  name: "Test",
  provider: "local-openai-compatible",
  baseUrl: "http://127.0.0.1:3425/v1",
  model: "test-model",
};

function makeSession(callTool: ReturnType<typeof vi.fn>): McpSession {
  return {
    client: { callTool } as unknown as McpSession["client"],
    tools: [tool],
    mode: "legacy",
    protocolVersion: "2025-11-25",
    endpoint: "http://127.0.0.1:9637/mcp",
  };
}

function completion(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MCP agent", () => {
  it("executes an automatic tool call and returns the final answer", async () => {
    const callTool = vi.fn().mockResolvedValue({
      content: [{ type: "text", text: "pong" }],
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        completion({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: { name: "device_ping", arguments: "{}" },
                  },
                ],
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        completion({
          choices: [{ message: { role: "assistant", content: "设备在线。" } }],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const events: AgentEvent[] = [];
    const result = await runMcpAgent({
      prompt: "ping",
      profile,
      apiKey: "test-key",
      session: makeSession(callTool),
      signal: new AbortController().signal,
      onEvent: (event) => events.push(event),
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(callTool).toHaveBeenCalledTimes(1);
    expect(result.finalText).toBe("设备在线。");
    expect(result.toolCalls[0].status).toBe("ok");
    expect(events.some((event) => event.type === "tool" && event.call.status === "ok")).toBe(true);
  });

  it("reports a tool error back to the model instead of crashing", async () => {
    const callTool = vi.fn().mockRejectedValue(new Error("bridge offline"));
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        completion({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    id: "call_2",
                    type: "function",
                    function: { name: "device_ping", arguments: "{}" },
                  },
                ],
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        completion({
          choices: [{ message: { role: "assistant", content: "Bridge 不可用。" } }],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await runMcpAgent({
      prompt: "ping",
      profile,
      apiKey: "",
      session: makeSession(callTool),
      signal: new AbortController().signal,
      onEvent: () => undefined,
    });

    expect(result.toolCalls[0].status).toBe("error");
    expect(result.toolCalls[0].error).toContain("bridge offline");
    expect(result.finalText).toBe("Bridge 不可用。");
  });

  it("keeps standard JSON Schema and drops MCP annotations", () => {
    const converted = toOpenAiTools([tool]);
    expect(converted).toHaveLength(1);
    const parameters = (converted[0] as { function: { parameters: Record<string, unknown> } }).function.parameters;
    const properties = parameters.properties as Record<string, Record<string, unknown>>;
    expect(properties.note.type).toBe("string");
    expect(properties.note["x-mcp-header"]).toBeUndefined();
    expect(parameters.type).toBe("object");
  });

  it("omits long base64 payloads from tool results", () => {
    const text = toolResultToText({
      content: [{ type: "image", data: "A".repeat(5000) }],
    });
    expect(text).toContain("数据已省略");
    expect(text).not.toContain("A".repeat(5000));
  });
});
