import type { Block, Project } from "../autojs/models";
import { describeBlock, flattenBlocks } from "./block-editor";

export type BlockDiffItem = {
  kind: "added" | "modified" | "removed";
  label: string;
  detail: string;
};

function toItem(kind: BlockDiffItem["kind"], block: Block): BlockDiffItem {
  const { title, detail } = describeBlock(block);
  return { kind, label: title, detail };
}

function contentKey(block: Block): string {
  return `${block.type}:${JSON.stringify(block.params ?? {})}`;
}

/** Root-flow block changes between two snapshots, matched by block id. */
export function diffProjectBlocks(before: Project, after: Project): BlockDiffItem[] {
  const beforeFlat = flattenBlocks(before.root);
  const afterFlat = flattenBlocks(after.root);
  const beforeById = new Map(beforeFlat.map((block) => [block.id, block]));
  const afterIds = new Set(afterFlat.map((block) => block.id));

  const changed = afterFlat.flatMap((block) => {
    const prev = beforeById.get(block.id);
    if (!prev) return [toItem("added", block)];
    return contentKey(prev) !== contentKey(block) ? [toItem("modified", block)] : [];
  });
  const removed = beforeFlat
    .filter((block) => !afterIds.has(block.id))
    .map((block) => toItem("removed", block));
  return [...changed, ...removed];
}
