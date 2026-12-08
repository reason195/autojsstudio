import { describe, expect, it } from "vitest";
import { aiProjectSchema, isSafeCondition, parseAiRewriteContent } from "../lib/autojs/ai-schema";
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
