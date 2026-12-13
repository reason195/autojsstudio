import { describe, expect, it } from "vitest";

import { aiProjectSchema } from "../lib/autojs/ai-schema";
import {
  AI_OPAQUE_MARKER_PREFIX,
  restoreOpaqueBlocks,
  toAiProject,
} from "../lib/autojs/ai-projection";
import type { Block, Project } from "../lib/autojs/models";
import type { UiNode, UiSnapshot } from "../lib/mcp/ui-tree";
import { buildTapBlock } from "../lib/studio/tap-builder";

function makeNode(overrides: Partial<UiNode> = {}): UiNode {
  return {
    key: "n1",
    index: 0,
    parentIndex: -1,
    depth: 1,
    indexInParent: 0,
    childCount: 0,
    className: "android.widget.Button",
    text: "立即签到",
    desc: "",
    id: "com.demo:id/sign",
    bounds: { left: 108, top: 480, right: 972, bottom: 720 },
    center: [540, 600],
    clickable: true,
    longClickable: false,
    editable: false,
    scrollable: false,
    checkable: false,
    checked: false,
    enabled: true,
    visible: true,
    focused: false,
    selected: false,
    ...overrides,
  };
}

function makeSnapshot(nodes: UiNode[]): UiSnapshot {
  return {
    nodes,
    window: { packageName: "com.demo" },
    screen: { width: 1080, height: 2400 },
    source: "ui_dump",
    truncated: false,
    capturedAt: Date.now(),
    signature: "sig-1",
  };
}

const clickNode = makeNode();
const clickBlock = buildTapBlock({
  action: "click",
  node: clickNode,
  snapshot: makeSnapshot([clickNode]),
  waitSec: 2,
});

const editNode = makeNode({
  key: "n2",
  index: 1,
  className: "android.widget.EditText",
  text: "",
  id: "com.demo:id/input",
  editable: true,
  clickable: false,
});
const inputBlock = buildTapBlock({
  action: "inputText",
  node: editNode,
  snapshot: makeSnapshot([editNode]),
  inputText: "abc",
  onMissing: "skip",
});

function makeProject(root: Block[]): Project {
  return {
    id: "project-1",
    name: "投影测试",
    targetVersion: "6.8.0+",
    runtime: "Rhino 2.0.0-SNAPSHOT",
    root,
    modules: [],
  };
}

const project = makeProject([
  { id: "wait-accessibility", type: "waitForAccessibility" },
  { id: "click-1", ...clickBlock },
  { id: "input-1", ...inputBlock },
  { id: "typed-sleep", type: "sleep", params: { ms: 1000 } },
  { id: "custom-toast", type: "toast", params: { message: "hi", custom: "unsupported" } },
]);

describe("AI project projection", () => {
  it("projects recorded steps into locked markers without leaking code", () => {
    const { project: aiProject, opaqueBlocks } = toAiProject(project);

    expect(aiProjectSchema.safeParse(aiProject).success).toBe(true);
    expect(opaqueBlocks.size).toBe(2);
    expect(aiProject.root[1]).toMatchObject({ id: "click-1", type: "log" });
    expect(aiProject.root[1].params?.message).toContain(AI_OPAQUE_MARKER_PREFIX);
    expect(JSON.stringify(aiProject)).not.toContain("__clickByBounds");
    expect(aiProject.root[2]).toMatchObject({ id: "input-1", type: "inputText" });
    expect(aiProject.root[2].params).toMatchObject({
      value: "abc",
      onMissing: "skip",
    });
    expect(aiProject.root[4].type).toBe("log");
  });

  it("restores locked blocks verbatim while keeping new AI blocks", () => {
    const { project: aiProject, opaqueBlocks } = toAiProject(project);
    const output = {
      ...aiProject,
      root: [...aiProject.root, { id: "extra", type: "sleep" as const, params: { ms: 500 } }],
    };

    const restored = restoreOpaqueBlocks(output, opaqueBlocks);
    expect(restored.root[1]).toEqual(project.root[1]);
    expect(restored.root[2]).toEqual(project.root[2]);
    expect(restored.root.at(-1)).toEqual({ id: "extra", type: "sleep", params: { ms: 500 } });
  });

  it("rejects outputs that delete, spoof, or rewrite locked markers", () => {
    const { project: aiProject, opaqueBlocks } = toAiProject(project);

    const dropped = {
      ...aiProject,
      root: aiProject.root.filter((block) => block.id !== "click-1"),
    };
    expect(() => restoreOpaqueBlocks(dropped, opaqueBlocks)).toThrow(/缺少 1 个已录制步骤/);

    const spoofed = {
      ...aiProject,
      root: [
        ...aiProject.root,
        {
          id: "spoof",
          type: "log" as const,
          params: { message: `${AI_OPAQUE_MARKER_PREFIX} #99 假步骤` },
        },
      ],
    };
    expect(() => restoreOpaqueBlocks(spoofed, opaqueBlocks)).toThrow(/未知的锁定步骤标记/);

    const rewritten = {
      ...aiProject,
      root: aiProject.root.map((block) =>
        block.id === "click-1" ? { id: "click-1", type: "back" as const } : block,
      ),
    };
    expect(() => restoreOpaqueBlocks(rewritten, opaqueBlocks)).toThrow(/修改了锁定步骤/);
  });

  it("locks unsafe expressions and preserves nested recorded blocks", () => {
    const nested = makeProject([
      {
        id: "if-1",
        type: "if",
        params: { condition: "ready" },
        body: [{ id: "nested-click", ...clickBlock }],
      },
      { id: "if-2", type: "if", params: { condition: "require('fs')" } },
    ]);
    const { project: aiProject, opaqueBlocks } = toAiProject(nested);

    expect(aiProject.root[0].body?.[0]).toMatchObject({ id: "nested-click", type: "log" });
    expect(aiProject.root[1].type).toBe("log");
    expect(opaqueBlocks.has("if-2")).toBe(true);

    const restored = restoreOpaqueBlocks(aiProject, opaqueBlocks);
    expect(restored.root[0].body?.[0]).toEqual(nested.root[0].body?.[0]);
    expect(restored.root[1]).toEqual(nested.root[1]);
  });
});
