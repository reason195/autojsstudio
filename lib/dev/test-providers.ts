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

function loadDevTestProviders(): TestProviders | null {
  const isDev = typeof __DEV__ !== "undefined" && __DEV__;
  // Opt-in for personal release builds: EXPO_PUBLIC_BUNDLE_TEST_PROVIDERS=1 bundles presets (incl. tokens/apiKeys) in plain text.
  const bundleInRelease = process.env.EXPO_PUBLIC_BUNDLE_TEST_PROVIDERS === "1";
  if (!isDev && !bundleInRelease) {
    return null;
  }
  try {
    // Loaded conditionally so local credentials are not bundled into production builds unless explicitly opted in.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("./test-providers.local.json") as TestProviders;
  } catch {
    return null;
  }
}

export function getTestProviders(): TestProviders | null {
  const parsed = loadDevTestProviders();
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
