import { afterEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_MODELS, fetchAvailableModels } from "../lib/autojs/ai-models";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("model list discovery", () => {
  it("reads and sorts model ids from an OpenAI-compatible /models response", async () => {
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ id: "zeta" }, { id: "alpha" }, { id: "alpha" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ) as typeof fetch;

    const result = await fetchAvailableModels({
      baseUrl: "https://api.example.com/v1",
      provider: "openai-compatible",
      apiKey: "test",
    });
    expect(result.source).toBe("remote");
    expect(result.models).toEqual(["alpha", "zeta"]);
  });

  it("falls back to common models when the endpoint fails", async () => {
    globalThis.fetch = vi.fn(async () => new Response("nope", { status: 503 })) as typeof fetch;

    const result = await fetchAvailableModels({
      baseUrl: "https://api.example.com/v1",
      provider: "openai-compatible",
    });
    expect(result.source).toBe("fallback");
    expect(result.models).toEqual(FALLBACK_MODELS);
    expect(result.notice).toContain("503");
  });

  it("rejects remote HTTP endpoints but allows local HTTP", async () => {
    await expect(
      fetchAvailableModels({
        baseUrl: "http://api.example.com/v1",
        provider: "openai-compatible",
      }),
    ).rejects.toThrow(/HTTPS/);

    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ data: [{ id: "local-model" }] }), { status: 200 }),
    ) as typeof fetch;
    const local = await fetchAvailableModels({
      baseUrl: "http://192.168.1.12:3425/v1",
      provider: "local-openai-compatible",
    });
    expect(local.models).toEqual(["local-model"]);
  });
});
