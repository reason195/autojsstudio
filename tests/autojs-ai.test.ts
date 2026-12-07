import { describe, expect, it, vi } from "vitest";
import type { InvokeParams, InvokeResult } from "../server/_core/llm";
import { aiProjectSchema, isSafeCondition, parseAiRewriteContent } from "../lib/autojs/ai-schema";
import { AUTOJS_REWRITE_MODEL, rewriteProject } from "../server/autojs/rewrite";
import { sampleProject } from "../lib/studio/sample-project";

const safeSampleProject = aiProjectSchema.parse(sampleProject);
const goodResponse = {
  project: {
    ...safeSampleProject,
    root: [
      { id: "wait-accessibility", type: "waitForAccessibility" },
      { id: "safe-click", type: "clickSelector", params: { text: "签到", timeout: 3000 } },
    ],
  },
  summary: "等待无障碍服务后点击签到。",
};

describe("AI Block DSL security schema", () => {
  it("accepts a valid strict project and fenced JSON response", () => {
    const result = parseAiRewriteContent(`\`\`\`json\n${JSON.stringify(goodResponse)}\n\`\`\``);
    expect(result.project.root).toHaveLength(2);
    expect(result.project.id).toBe(sampleProject.id);
  });

  it("rejects rawJs and unknown block fields", () => {
    const unsafe = {
      ...goodResponse,
      project: {
        ...goodResponse.project,
        root: [{ id: "injected", type: "rawJs", params: { code: "device.wakeUp()" } }],
      },
    };
    expect(aiProjectSchema.safeParse(unsafe.project).success).toBe(false);
    expect(() => parseAiRewriteContent(JSON.stringify(unsafe))).toThrow(/安全校验/);
  });

  it("only permits non-executable conditions and scalar list expressions", () => {
    expect(isSafeCondition("count > 1 && ready")).toBe(true);
    expect(isSafeCondition("globalThis.process.exit()")).toBe(false);
    const unsafe = {
      ...goodResponse.project,
      root: [{ id: "branch", type: "if", params: { condition: "require('fs')" } }],
    };
    expect(aiProjectSchema.safeParse(unsafe).success).toBe(false);
  });

  it("rejects duplicate ids and excess project size", () => {
    const duplicate = {
      ...goodResponse.project,
      root: [
        { id: "same", type: "back" },
        { id: "same", type: "home" },
      ],
    };
    expect(aiProjectSchema.safeParse(duplicate).success).toBe(false);
    const tooMany = {
      ...goodResponse.project,
      root: Array.from({ length: 81 }, (_, index) => ({ id: `block-${index}`, type: "back" })),
    };
    expect(aiProjectSchema.safeParse(tooMany).success).toBe(false);
  });
});

describe("server AI rewrite route logic", () => {
  it("validates model availability and parses mocked output without a live model call", async () => {
    const mockResponse: InvokeResult = {
      id: "mock",
      created: 0,
      model: AUTOJS_REWRITE_MODEL,
      choices: [{ index: 0, message: { role: "assistant" as const, content: JSON.stringify(goodResponse) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
    };
    const invoke = vi.fn(async (_params: InvokeParams) => mockResponse);
    const getModels = vi.fn(async () => ({
      object: "list" as const,
      data: [{ id: AUTOJS_REWRITE_MODEL, object: "model" as const, created: 0, owned_by: "test" }],
    }));
    const result = await rewriteProject(
      { prompt: "点击签到", project: safeSampleProject },
      { getModels, invoke },
    );
    expect(result.project.root).toHaveLength(2);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0]?.[0]).toMatchObject({ model: AUTOJS_REWRITE_MODEL, max_tokens: 2400 });
  });

  it("does not invoke completion when model is absent from the live project catalog", async () => {
    const invoke = vi.fn();
    await expect(
      rewriteProject(
        { prompt: "改写", project: safeSampleProject },
        {
          getModels: async () => ({ object: "list", data: [] }),
          invoke: async (_params: InvokeParams) => {
            invoke();
            throw new Error("must not invoke without a catalog match");
          },
        },
      ),
    ).rejects.toThrow(AUTOJS_REWRITE_MODEL);
    expect(invoke).not.toHaveBeenCalled();
  });
});
