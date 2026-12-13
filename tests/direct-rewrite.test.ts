import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiServiceCredentials } from "../lib/autojs/ai-types";
import type { Project } from "../lib/autojs/models";

import {
  AiServiceNotConfiguredError,
  rewriteProjectWithUserConfig,
} from "../lib/autojs/direct-rewrite";

const mocks = vi.hoisted(() => ({
  getDefaultAiServiceCredentials: vi.fn<() => Promise<AiServiceCredentials | null>>(),
}));

vi.mock("../lib/autojs/ai-service-store", () => ({
  getDefaultAiServiceCredentials: mocks.getDefaultAiServiceCredentials,
}));

const baseProject: Project = {
  id: "checkin-demo",
  name: "示例项目",
  targetVersion: "6.8.0+",
  runtime: "Rhino 2.0.0-SNAPSHOT",
  root: [{ id: "w1", type: "waitForAccessibility" }],
  modules: [],
};

const defaultCredentials: AiServiceCredentials = {
  profile: {
    id: "p1",
    name: "Local",
    provider: "local-openai-compatible",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "test-model",
  },
  apiKey: "secret-key",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  mocks.getDefaultAiServiceCredentials.mockReset();
});

describe("direct AI project rewrite", () => {
  it("throws AiServiceNotConfiguredError when no default AI service is saved", async () => {
    mocks.getDefaultAiServiceCredentials.mockResolvedValue(null);
    await expect(
      rewriteProjectWithUserConfig({
        prompt: "加一个 1 秒等待",
        project: baseProject,
      }),
    ).rejects.toBeInstanceOf(AiServiceNotConfiguredError);
  });

  it("applies a valid rewritten project and returns model metadata", async () => {
    mocks.getDefaultAiServiceCredentials.mockResolvedValue(defaultCredentials);
    const rewritten: Project = {
      ...baseProject,
      root: [
        { id: "w1", type: "waitForAccessibility" },
        { id: "s1", type: "sleep", params: { ms: 1000 } },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  project: rewritten,
                  summary: "新增 1 秒等待",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await rewriteProjectWithUserConfig({
      prompt: "增加 1 秒等待",
      project: baseProject,
    });

    expect(result.model).toBe("test-model");
    expect(result.summary).toBe("新增 1 秒等待");
    expect(result.project.root).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rewrites recorded projects by locking rawJs steps and restoring them verbatim", async () => {
    mocks.getDefaultAiServiceCredentials.mockResolvedValue(defaultCredentials);
    const recorded: Project = {
      ...baseProject,
      root: [
        { id: "w1", type: "waitForAccessibility" },
        {
          id: "tap-1",
          type: "rawJs",
          params: { code: "// [TAP:click] 点击「签到」\n__clickRatioFallback(0.5, 0.5);" },
        },
        {
          id: "input-1",
          type: "inputText",
          params: {
            id: "input",
            text: "abc",
            value: "abc",
            timeout: 3000,
            onMissing: "skip",
          },
        },
      ],
    };

    let sentUserContent = "";
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const requestBody = JSON.parse(String(init?.body)) as {
        messages: { content: string }[];
      };
      sentUserContent = requestBody.messages[1].content;
      const userContent = JSON.parse(sentUserContent) as {
        currentProject: Project;
      };
      const rewritten = {
        ...userContent.currentProject,
        root: [
          ...userContent.currentProject.root,
          { id: "extra-sleep", type: "sleep", params: { ms: 500 } },
        ],
      };
      return new Response(
        JSON.stringify({
          choices: [
            { message: { content: JSON.stringify({ project: rewritten, summary: "新增等待" }) } },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await rewriteProjectWithUserConfig({
      prompt: "在末尾加 0.5 秒等待",
      project: recorded,
    });

    expect(sentUserContent).not.toContain("__clickRatioFallback");
    expect(sentUserContent).toContain("[锁定步骤]");
    expect(result.project.root).toHaveLength(4);
    expect(result.project.root[1]).toEqual(recorded.root[1]);
    expect(result.project.root[2]).toEqual(recorded.root[2]);
    expect(result.project.root[3]).toEqual({
      id: "extra-sleep",
      type: "sleep",
      params: { ms: 500 },
    });
  });

  it("rejects AI responses that tamper with project id", async () => {
    mocks.getDefaultAiServiceCredentials.mockResolvedValue(defaultCredentials);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    project: { ...baseProject, id: "tampered-id" },
                    summary: "修改了 id",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(
      rewriteProjectWithUserConfig({
        prompt: "增加步骤",
        project: baseProject,
      }),
    ).rejects.toThrow(/项目标识或运行时版本/);
  });

  it("maps HTTP error statuses to safe user-facing Chinese messages", async () => {
    mocks.getDefaultAiServiceCredentials.mockResolvedValue(defaultCredentials);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("unauthorized", { status: 401 })),
    );

    await expect(
      rewriteProjectWithUserConfig({
        prompt: "增加步骤",
        project: baseProject,
      }),
    ).rejects.toThrow(/拒绝了 API Key/);

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("too large", { status: 413 })));
    await expect(
      rewriteProjectWithUserConfig({
        prompt: "增加步骤",
        project: baseProject,
      }),
    ).rejects.toThrow(/请求过大/);
  });

  it("rejects empty or oversized prompts before network calls", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      rewriteProjectWithUserConfig({ prompt: "   ", project: baseProject }),
    ).rejects.toThrow(/请先描述/);
    await expect(
      rewriteProjectWithUserConfig({
        prompt: "a".repeat(1201),
        project: baseProject,
      }),
    ).rejects.toThrow(/1200/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
