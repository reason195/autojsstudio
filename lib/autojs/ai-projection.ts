import {
  AI_ALLOWED_PARAMS,
  AI_BLOCK_TYPES,
  aiProjectSchema,
  isSafeCondition,
  isSafeListExpression,
  type AiBlock,
  type AiBlockType,
  type AiProject,
} from "./ai-schema";
import {
  NATIVE_SELECTOR_BY,
  SCROLL_DIRECTIONS,
  SCROLL_METHODS,
  TARGET_SELECTOR_BY,
  type Block,
  type Project,
  type ProjectModule,
} from "./models";

/**
 * Recorded (`rawJs`) and otherwise non-model-friendly blocks cannot be sent to
 * the AI DSL directly. They are replaced with read-only `log` markers in the
 * projected project and restored verbatim after the model returns.
 */
export const AI_OPAQUE_MARKER_PREFIX = "[锁定步骤]";

const AI_BLOCK_TYPE_SET = new Set<string>(AI_BLOCK_TYPES);
const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]{0,39}$/;
const PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

export type AiProjection = {
  project: AiProject;
  opaqueBlocks: Map<string, Block>;
};

function cloneBlock(block: Block): Block {
  return JSON.parse(JSON.stringify(block)) as Block;
}

/** A short, code-free label so the model can reason about a locked step. */
function describeOpaqueBlock(block: Block): string {
  const code = typeof block.params?.code === "string" ? block.params.code : "";
  const firstLine = code.split("\n")[0]?.trim() ?? "";
  const tapLabel = /^\/\/\s*\[TAP:[A-Za-z]+\]\s*(.*)$/.exec(firstLine);
  const label = (tapLabel?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  return label || "已录制的自定义 JavaScript 步骤";
}

function markerMessage(block: Block, ordinal: number): string {
  return `${AI_OPAQUE_MARKER_PREFIX} #${ordinal} ${describeOpaqueBlock(block)}`;
}

type ProjectionContext = {
  opaqueBlocks: Map<string, Block>;
  ordinal: number;
};

function markerFor(block: Block, ctx: ProjectionContext): AiBlock {
  ctx.opaqueBlocks.set(block.id, cloneBlock(block));
  ctx.ordinal += 1;
  return {
    id: block.id,
    type: "log",
    params: { message: markerMessage(block, ctx.ordinal) },
  };
}

function sanitizeParams(
  type: AiBlockType,
  params: Block["params"],
): { params: Record<string, string | number | boolean> } | null {
  const allowed = new Set(AI_ALLOWED_PARAMS[type]);
  const next: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params ?? {})) {
    if (!allowed.has(key)) return null;
    if (value === undefined) continue;
    if (typeof value === "number" && !Number.isFinite(value)) return null;
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
      return null;
    }
    next[key] = value;
  }
  return { params: next };
}

/** Mirrors the value rules enforced by `blockSchema.superRefine`. */
function satisfiesValueRules(
  type: AiBlockType,
  params: Record<string, string | number | boolean>,
): boolean {
  if (type === "if" || type === "whileGuard") {
    return (
      params.condition === undefined ||
      (typeof params.condition === "string" && isSafeCondition(params.condition))
    );
  }
  if (type === "forOf") {
    if (
      params.item !== undefined &&
      (typeof params.item !== "string" || !IDENTIFIER_RE.test(params.item))
    ) {
      return false;
    }
    return (
      params.list === undefined ||
      (typeof params.list === "string" && isSafeListExpression(params.list))
    );
  }
  if (type === "ocr") {
    return (
      params.engine === undefined || ["mlkit", "paddle", "rapid"].includes(String(params.engine))
    );
  }
  if (type === "launchApp") {
    return (
      params.packageName === undefined ||
      (typeof params.packageName === "string" && PACKAGE_RE.test(params.packageName))
    );
  }
  if (type === "intent") {
    return (
      params.url === undefined ||
      (typeof params.url === "string" && /^https?:\/\//i.test(params.url))
    );
  }
  if (type === "inputText" || type === "waitForElement") {
    const policies = type === "waitForElement" ? ["skip", "retry", "pause"] : ["skip", "pause"];
    return (
      params.onMissing === undefined ||
      (typeof params.onMissing === "string" && policies.includes(params.onMissing))
    );
  }
  if (
    type === "smartClick" ||
    type === "clickIfExists" ||
    type === "scrollUntil" ||
    type === "typeInto" ||
    type === "waitForStable" ||
    type === "waitForGone" ||
    type === "backUntil" ||
    type === "toggleNode"
  ) {
    if (
      params.by !== undefined &&
      (typeof params.by !== "string" ||
        !(NATIVE_SELECTOR_BY as readonly string[]).includes(params.by))
    ) {
      return false;
    }
  }
  if (type === "clickAny") {
    if (
      params.by !== undefined &&
      (typeof params.by !== "string" ||
        !(TARGET_SELECTOR_BY as readonly string[]).includes(params.by))
    ) {
      return false;
    }
  }
  if (type === "scrollUntil") {
    if (
      params.direction !== undefined &&
      (typeof params.direction !== "string" ||
        !(SCROLL_DIRECTIONS as readonly string[]).includes(params.direction))
    ) {
      return false;
    }
    if (
      params.method !== undefined &&
      (typeof params.method !== "string" ||
        !(SCROLL_METHODS as readonly string[]).includes(params.method))
    ) {
      return false;
    }
    if (
      params.varName !== undefined &&
      params.varName !== "" &&
      (typeof params.varName !== "string" || !IDENTIFIER_RE.test(params.varName))
    ) {
      return false;
    }
  }
  for (const boolKey of [
    "climb",
    "gestureFallback",
    "clear",
    "submit",
    "verify",
    "once",
    "bringToFront",
    "checked",
  ] as const) {
    if (params[boolKey] !== undefined && typeof params[boolKey] !== "boolean") {
      return false;
    }
  }
  return true;
}

function sanitizeBlock(block: Block, ctx: ProjectionContext): AiBlock | null {
  if (!AI_BLOCK_TYPE_SET.has(block.type)) return null;
  const type = block.type as AiBlockType;
  const sanitized = sanitizeParams(type, block.params);
  if (!sanitized || !satisfiesValueRules(type, sanitized.params)) return null;

  const next: AiBlock = { id: block.id, type };
  if (Object.keys(sanitized.params).length > 0) next.params = sanitized.params;
  for (const slot of ["body", "else", "catch"] as const) {
    const children = block[slot];
    if (!children) continue;
    next[slot] = children.map((child) => sanitizeBlock(child, ctx) ?? markerFor(child, ctx));
  }
  return next;
}

/**
 * Projects any local Project into the strict AI Block DSL. Unsupported blocks
 * (recorded rawJs, unknown params, unsafe expressions) become locked markers so
 * the model can keep them in place without ever seeing executable code.
 */
export function toAiProject(project: Project): AiProjection {
  const ctx: ProjectionContext = { opaqueBlocks: new Map(), ordinal: 0 };
  const convert = (blocks: Block[]): AiBlock[] =>
    blocks.map((block) => sanitizeBlock(block, ctx) ?? markerFor(block, ctx));
  const modules: AiProject["modules"] = project.modules.map((module) => ({
    name: module.name,
    ...(module.params ? { params: [...module.params] } : {}),
    blocks: convert(module.blocks),
  }));

  const candidate: AiProject = {
    id: project.id,
    name: project.name,
    targetVersion: project.targetVersion,
    runtime: project.runtime,
    root: convert(project.root),
    modules,
  };
  const validated = aiProjectSchema.safeParse(candidate);
  if (!validated.success) {
    throw new Error(
      `当前项目无法转换为 AI 安全模型：${validated.error.issues[0]?.message ?? "结构不匹配"}`,
    );
  }
  return { project: validated.data, opaqueBlocks: ctx.opaqueBlocks };
}

function isMarkerBlock(block: AiBlock): boolean {
  return (
    block.type === "log" &&
    typeof block.params?.message === "string" &&
    block.params.message.startsWith(AI_OPAQUE_MARKER_PREFIX)
  );
}

/**
 * Replaces every projected marker with its original block and rejects outputs
 * that drop, rename, or repurpose locked steps.
 */
export function restoreOpaqueBlocks(project: AiProject, opaqueBlocks: Map<string, Block>): Project {
  const restoredIds = new Set<string>();
  const restoreList = (blocks: AiBlock[]): Block[] =>
    blocks.map((block) => {
      const original = opaqueBlocks.get(block.id);
      if (original) {
        if (!isMarkerBlock(block)) {
          throw new Error("AI 修改了锁定步骤的标记结构，已拒绝覆盖当前草稿。");
        }
        restoredIds.add(block.id);
        return cloneBlock(original);
      }
      if (isMarkerBlock(block)) {
        throw new Error("AI 返回了未知的锁定步骤标记，已拒绝覆盖当前草稿。");
      }
      const restored: Block = { id: block.id, type: block.type };
      if (block.params) restored.params = { ...block.params };
      for (const slot of ["body", "else", "catch"] as const) {
        if (block[slot]) restored[slot] = restoreList(block[slot]);
      }
      return restored;
    });

  const root = restoreList(project.root);
  const modules: ProjectModule[] = project.modules.map((module) => ({
    name: module.name,
    ...(module.params ? { params: [...module.params] } : {}),
    blocks: restoreList(module.blocks),
  }));

  const missing = [...opaqueBlocks.keys()].filter((id) => !restoredIds.has(id));
  if (missing.length > 0) {
    throw new Error(`AI 输出缺少 ${missing.length} 个已录制步骤，已拒绝覆盖当前草稿。`);
  }

  return {
    id: project.id,
    name: project.name,
    targetVersion: project.targetVersion,
    runtime: project.runtime,
    root,
    modules,
  };
}
