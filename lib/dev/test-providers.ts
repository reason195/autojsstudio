import raw from "./test-providers.local.json";

export type TestMcpMode = "modern" | "legacy";

export type TestMcpProvider = {
  id: string;
  name: string;
  endpoint: string;
  token?: string;
  mode?: TestMcpMode;
  protocolVersion?: string;
  default?: boolean;
};

export type TestAiProvider = {
  id: string;
  name: string;
  provider: "openai-compatible" | "local-openai-compatible";
  baseUrl: string;
  model: string;
  apiKey: string;
  default?: boolean;
};

export type TestProviders = {
  autoExecuteTools?: boolean;
  mcp: TestMcpProvider[];
  ai: TestAiProvider[];
};

const parsed = raw as unknown as TestProviders;

export function getTestProviders(): TestProviders | null {
  if (!parsed || !Array.isArray(parsed.mcp) || !Array.isArray(parsed.ai)) {
    return null;
  }
  return {
    autoExecuteTools: parsed.autoExecuteTools === true,
    mcp: parsed.mcp.filter(
      (item) =>
        item &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.endpoint === "string",
    ),
    ai: parsed.ai.filter(
      (item) =>
        item &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.baseUrl === "string" &&
        typeof item.model === "string" &&
        typeof item.apiKey === "string",
    ),
  };
}

export function getDefaultTestMcp(): TestMcpProvider | null {
  const providers = getTestProviders();
  if (!providers?.mcp.length) return null;
  return providers.mcp.find((item) => item.default) ?? providers.mcp[0];
}

export function getDefaultTestAi(): TestAiProvider | null {
  const providers = getTestProviders();
  if (!providers?.ai.length) return null;
  return providers.ai.find((item) => item.default) ?? providers.ai[0];
}
