import { describe, expect, it } from "vitest";
import type { Project } from "../lib/autojs/models";
import { diffProjectBlocks } from "../lib/studio/block-diff";
import {
  collectBlockIds,
  countProjectBlocks,
  findBlockPath,
  flattenBlocks,
} from "../lib/studio/block-editor";

function createProject(): Project {
  return {
    id: "project",
    name: "Tree test",
    targetVersion: "6.8.0+",
    runtime: "Rhino 2.0.0-SNAPSHOT",
    root: [
      {
        id: "if",
        type: "if",
        params: { condition: "ready" },
        body: [{ id: "sleep", type: "sleep", params: { ms: 100 } }],
        else: [
          {
            id: "try",
            type: "tryCatch",
            catch: [{ id: "log", type: "log", params: { message: "failed" } }],
          },
        ],
      },
    ],
    modules: [
      {
        name: "helper",
        blocks: [{ id: "module-back", type: "back" }],
      },
    ],
  };
}

describe("block tree traversal", () => {
  it("flattens every slot in pre-order and includes modules in project totals and IDs", () => {
    const project = createProject();
    expect(flattenBlocks(project.root).map((block) => block.id)).toEqual([
      "if",
      "sleep",
      "try",
      "log",
    ]);
    expect(countProjectBlocks(project)).toBe(5);
    expect(collectBlockIds(project)).toEqual(new Set(["if", "sleep", "try", "log", "module-back"]));
  });

  it("finds the containing list path for root and deeply nested blocks", () => {
    const root = createProject().root;
    expect(findBlockPath(root, "if")).toEqual([]);
    expect(findBlockPath(root, "sleep")).toEqual([{ blockId: "if", slot: "body" }]);
    expect(findBlockPath(root, "log")).toEqual([
      { blockId: "if", slot: "else" },
      { blockId: "try", slot: "catch" },
    ]);
    expect(findBlockPath(root, "missing")).toBeNull();
  });
});

describe("project block diff", () => {
  it("matches nested changes by ID and reports additions, modifications, and removals", () => {
    const before = createProject();
    const after = createProject();
    after.root = [
      {
        ...after.root[0],
        body: [
          { id: "sleep", type: "sleep", params: { ms: 250 } },
          { id: "new-toast", type: "toast", params: { message: "done" } },
        ],
        else: [],
      },
    ];

    expect(diffProjectBlocks(before, after)).toEqual([
      expect.objectContaining({ kind: "modified", label: "延时等待" }),
      expect.objectContaining({ kind: "added", label: "弹出提示" }),
      expect.objectContaining({ kind: "removed", label: "异常捕获 (try / catch)" }),
      expect.objectContaining({ kind: "removed", label: "输出日志" }),
    ]);
  });

  it("ignores untouched blocks and module-only changes in the root-flow detail", () => {
    const before = createProject();
    const after = createProject();
    expect(diffProjectBlocks(before, after)).toEqual([]);

    after.modules[0].blocks = [{ id: "module-back", type: "home" }];
    expect(diffProjectBlocks(before, after)).toEqual([]);
    expect(countProjectBlocks(after)).toBe(countProjectBlocks(before));
  });
});
