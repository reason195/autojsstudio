import { describe, expect, it } from "vitest";

import {
  DEFAULT_PROXYPIN_ENDPOINT,
  loadProxypinEndpoint,
  PROXYPIN_ENDPOINT_STORAGE_KEY,
  saveProxypinEndpoint,
} from "../lib/mcp/connect";
import type { BridgeHistoryStorage } from "../lib/mcp/bridge-history";

function makeMemoryStorage(): BridgeHistoryStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async getItem(key: string) {
      return data.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe("independent ProxyPin MCP endpoint storage", () => {
  it("falls back to default local port 9127 when storage is empty", async () => {
    const storage = makeMemoryStorage();
    const endpoint = await loadProxypinEndpoint(storage);
    expect(endpoint).toBe(DEFAULT_PROXYPIN_ENDPOINT);
    expect(endpoint).toContain(":9127");
  });

  it("persists and reloads sanitized ProxyPin endpoint independently", async () => {
    const storage = makeMemoryStorage();
    const saved = await saveProxypinEndpoint("http://192.168.1.88:9127/mcp/", storage);
    expect(saved).toBe("http://192.168.1.88:9127/mcp");
    expect(storage.data.get(PROXYPIN_ENDPOINT_STORAGE_KEY)).toBe("http://192.168.1.88:9127/mcp");

    const loaded = await loadProxypinEndpoint(storage);
    expect(loaded).toBe("http://192.168.1.88:9127/mcp");
  });

  it("ignores invalid endpoint strings and keeps default fallback", async () => {
    const storage = makeMemoryStorage();
    const saved = await saveProxypinEndpoint("not-a-valid-url", storage);
    expect(saved).toBeNull();
    const loaded = await loadProxypinEndpoint(storage);
    expect(loaded).toBe(DEFAULT_PROXYPIN_ENDPOINT);
  });
});

import { buildAgentToolRegistry } from "../lib/autojs/mcp-agent";
import type { McpClient, McpTool } from "../lib/mcp/client";
import type { McpSession } from "../lib/mcp/session";

function makeMockSession(endpoint: string, toolNames: string[]): McpSession {
  const tools: McpTool[] = toolNames.map((name) => ({
    name,
    description: `${name} description`,
    inputSchema: { type: "object", properties: {} },
  }));
  return {
    client: {} as McpClient,
    tools,
    mode: "modern",
    protocolVersion: "2026-07-28",
    endpoint,
  };
}

describe("AI Agent multi-MCP tool registry with ProxyPin", () => {
  it("merges AutoJs6 and ProxyPin tools and routes each to its own session", () => {
    const autojs = makeMockSession("http://192.168.1.10:3344/mcp", ["ui_dump", "status"]);
    const proxypin = makeMockSession("http://127.0.0.1:9127/mcp", [
      "list_flows",
      "get_flow_detail",
      "status",
    ]);

    const registry = buildAgentToolRegistry(autojs, [
      { label: "ProxyPin", prefix: "proxypin_", session: proxypin },
    ]);

    expect(registry.sourceLabels).toEqual(["AutoJs6", "ProxyPin"]);
    expect(registry.lookup.get("ui_dump")?.session).toBe(autojs);
    expect(registry.lookup.get("list_flows")?.session).toBe(proxypin);
    expect(registry.lookup.get("get_flow_detail")?.session).toBe(proxypin);
    // Colliding tool name gets prefixed instead of overwriting primary session tool
    expect(registry.lookup.get("status")?.session).toBe(autojs);
    expect(registry.lookup.get("proxypin_status")?.session).toBe(proxypin);
  });

  it("works with ProxyPin alone when AutoJs6 session is not connected", () => {
    const proxypin = makeMockSession("http://127.0.0.1:9127/mcp", ["list_flows", "search_flows"]);
    const registry = buildAgentToolRegistry(null, [
      { label: "ProxyPin", prefix: "proxypin_", session: proxypin },
    ]);

    expect(registry.sourceLabels).toEqual(["ProxyPin"]);
    expect(registry.openAiTools).toHaveLength(2);
    expect(registry.lookup.get("list_flows")?.session).toBe(proxypin);
  });
});
