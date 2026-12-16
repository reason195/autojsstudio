import { z } from "zod";
import {
  AI_BLOCK_TYPES,
  NATIVE_SELECTOR_BY,
  SCROLL_DIRECTIONS,
  SCROLL_METHODS,
  TARGET_SELECTOR_BY,
  type AiBlockType,
} from "./models";

export { AI_BLOCK_TYPES, type AiBlockType };
export type AiBlock = {
  id: string;
  type: AiBlockType;
  params?: Record<string, string | number | boolean>;
  body?: AiBlock[];
  else?: AiBlock[];
  catch?: AiBlock[];
};

const paramValueSchema = z.union([
  z.string().max(1200),
  z.number().finite().min(-1_000_000).max(1_000_000),
  z.boolean(),
]);

const jsIdentifier = /^[A-Za-z_$][A-Za-z0-9_$]{0,39}$/;
const safeExpressionCharacters = /^[A-Za-z0-9_$\s.'"!<>=&|()+*%\[\]\-/]+$/;
const unsafeExpressionTokens =
  /\b(?:new|this|globalThis|window|document|process|require|eval|Function|constructor|prototype|__proto__|import|fetch|XMLHttpRequest|Java|Packages)\b/i;

export function isSafeCondition(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 160 &&
    safeExpressionCharacters.test(value) &&
    !unsafeExpressionTokens.test(value) &&
    !/\b[A-Za-z_$][A-Za-z0-9_$]*\s*\(/.test(value)
  );
}

export function isSafeListExpression(value: string): boolean {
  const trimmed = value.trim();
  if (jsIdentifier.test(trimmed)) return true;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return (
      Array.isArray(parsed) &&
      parsed.length <= 100 &&
      parsed.every(
        (item) =>
          item === null ||
          typeof item === "string" ||
          typeof item === "boolean" ||
          (typeof item === "number" && Number.isFinite(item)),
      )
    );
  } catch {
    return false;
  }
}

export const AI_ALLOWED_PARAMS: Record<AiBlockType, readonly string[]> = {
  waitForAccessibility: [],
  sleep: ["ms"],
  keepAwake: ["ms"],
  back: [],
  home: [],
  intent: ["url"],
  clickSelector: ["id", "desc", "text", "timeout"],
  swipe: ["x1", "y1", "x2", "y2", "duration"],
  launchApp: ["packageName", "appName", "waitMs"],
  waitForElement: ["id", "desc", "text", "timeout", "onMissing"],
  inputText: ["text", "id", "desc", "targetText", "value", "timeout", "onMissing"],
  clickPoint: ["x", "y"],
  toast: ["message"],
  log: ["message"],
  smartClick: ["by", "value", "timeout", "climb", "maxClimb", "gestureFallback", "compass"],
  clickIfExists: ["by", "value", "timeout"],
  clickAny: ["targets", "by", "timeout"],
  scrollUntil: ["by", "value", "direction", "maxSteps", "method", "timeout", "varName"],
  typeInto: ["by", "value", "text", "clear", "submit", "verify", "timeout"],
  dismissPopups: ["targets", "once", "maxRounds", "timeout"],
  waitForStable: ["by", "value", "timeout"],
  waitForGone: ["by", "value", "timeout"],
  launchAndWait: ["pkg", "timeout", "bringToFront"],
  backUntil: ["by", "value", "maxTimes", "delay"],
  backToApp: ["pkg", "maxTimes", "delay"],
  toggleNode: ["by", "value", "checked", "timeout"],
  selectClick: ["query", "timeout"],
  ocr: ["engine"],
  findColor: ["color", "x", "y", "width", "height"],
  findMultiColors: ["color", "dx", "dy", "extraColor"],
  barcodeDetectAll: [],
  yoloDetect: ["modelDir", "component"],
  if: ["condition"],
  forOf: ["item", "list"],
  whileGuard: ["condition", "max", "interval"],
  tryCatch: ["error"],
  flow: ["selector", "timeout"],
  mailSend: ["to", "subject", "body"],
};

const blockSchema: z.ZodType<AiBlock> = z.lazy(() =>
  z
    .object({
      id: z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$-]{0,39}$/),
      type: z.enum(AI_BLOCK_TYPES),
      params: z.record(z.string(), paramValueSchema).optional(),
      body: z.array(blockSchema).max(80).optional(),
      else: z.array(blockSchema).max(80).optional(),
      catch: z.array(blockSchema).max(80).optional(),
    })
    .strict()
    .superRefine((block, ctx) => {
      const params = block.params ?? {};
      const allowed = new Set(AI_ALLOWED_PARAMS[block.type]);
      for (const key of Object.keys(params)) {
        if (!allowed.has(key)) {
          ctx.addIssue({
            code: "custom",
            path: ["params", key],
            message: `Unsupported parameter '${key}' for ${block.type}`,
          });
        }
      }

      if (block.type === "if" || block.type === "whileGuard") {
        const condition = params.condition;
        if (
          condition !== undefined &&
          (typeof condition !== "string" || !isSafeCondition(condition))
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "condition"],
            message: "Condition must use the restricted, non-executable expression syntax",
          });
        }
      }

      if (block.type === "forOf") {
        if (
          params.item !== undefined &&
          (typeof params.item !== "string" || !jsIdentifier.test(params.item))
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "item"],
            message: "Loop item must be a simple JavaScript identifier",
          });
        }
        if (
          params.list !== undefined &&
          (typeof params.list !== "string" || !isSafeListExpression(params.list))
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "list"],
            message: "Loop list must be an identifier or a JSON scalar array",
          });
        }
      }

      if (
        block.type === "ocr" &&
        params.engine !== undefined &&
        !["mlkit", "paddle", "rapid"].includes(String(params.engine))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["params", "engine"],
          message: "Unsupported OCR engine",
        });
      }

      if (
        block.type === "launchApp" &&
        params.packageName !== undefined &&
        (typeof params.packageName !== "string" ||
          !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(params.packageName))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["params", "packageName"],
          message: "packageName must be an Android package name",
        });
      }

      if (
        block.type === "intent" &&
        params.url !== undefined &&
        (typeof params.url !== "string" || !/^https?:\/\//i.test(params.url))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["params", "url"],
          message: "Intent URL must use http or https",
        });
      }

      if (
        (block.type === "inputText" || block.type === "waitForElement") &&
        params.onMissing !== undefined
      ) {
        const policies =
          block.type === "waitForElement" ? ["skip", "retry", "pause"] : ["skip", "pause"];
        if (typeof params.onMissing !== "string" || !policies.includes(params.onMissing)) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "onMissing"],
            message: `onMissing must be ${policies.join(", ")}`,
          });
        }
      }

      if (
        (block.type === "smartClick" ||
          block.type === "clickIfExists" ||
          block.type === "scrollUntil" ||
          block.type === "typeInto" ||
          block.type === "waitForStable" ||
          block.type === "waitForGone" ||
          block.type === "backUntil" ||
          block.type === "toggleNode") &&
        params.by !== undefined &&
        (typeof params.by !== "string" ||
          !(NATIVE_SELECTOR_BY as readonly string[]).includes(params.by))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["params", "by"],
          message: "Unsupported selector matcher 'by'",
        });
      }

      if (
        block.type === "clickAny" &&
        params.by !== undefined &&
        (typeof params.by !== "string" ||
          !(TARGET_SELECTOR_BY as readonly string[]).includes(params.by))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["params", "by"],
          message: "Unsupported clickAny matcher 'by'",
        });
      }

      if (block.type === "scrollUntil") {
        if (
          params.direction !== undefined &&
          (typeof params.direction !== "string" ||
            !(SCROLL_DIRECTIONS as readonly string[]).includes(params.direction))
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "direction"],
            message: "scrollUntil direction must be down, up, left, or right",
          });
        }
        if (
          params.method !== undefined &&
          (typeof params.method !== "string" ||
            !(SCROLL_METHODS as readonly string[]).includes(params.method))
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "method"],
            message: "scrollUntil method must be action or gesture",
          });
        }
        if (
          params.varName !== undefined &&
          params.varName !== "" &&
          (typeof params.varName !== "string" || !jsIdentifier.test(params.varName))
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "varName"],
            message: "scrollUntil varName must be a simple JavaScript identifier",
          });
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
          ctx.addIssue({
            code: "custom",
            path: ["params", boolKey],
            message: `Parameter '${boolKey}' must be a boolean`,
          });
        }
      }
    }),
);

const moduleSchema = z
  .object({
    name: z.string().regex(jsIdentifier),
    params: z.array(z.string().regex(jsIdentifier)).max(8).optional(),
    blocks: z.array(blockSchema).max(80),
  })
  .strict();

export const aiProjectSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
    name: z.string().trim().min(1).max(80),
    targetVersion: z.literal("6.8.0+"),
    runtime: z.literal("Rhino 2.0.0-SNAPSHOT"),
    root: z.array(blockSchema).min(1).max(80),
    modules: z.array(moduleSchema).max(20),
  })
  .strict()
  .superRefine((project, ctx) => {
    const ids = new Set<string>();
    let count = 0;
    const visit = (blocks: AiBlock[], depth: number, path: (string | number)[]) => {
      for (let index = 0; index < blocks.length; index += 1) {
        const block = blocks[index];
        const blockPath = [...path, index];
        count += 1;
        if (depth > 6) {
          ctx.addIssue({
            code: "custom",
            path: blockPath,
            message: "Block nesting exceeds the safe limit",
          });
        }
        if (ids.has(block.id)) {
          ctx.addIssue({
            code: "custom",
            path: [...blockPath, "id"],
            message: "Block IDs must be unique",
          });
        }
        ids.add(block.id);
        visit(block.body ?? [], depth + 1, [...blockPath, "body"]);
        visit(block.else ?? [], depth + 1, [...blockPath, "else"]);
        visit(block.catch ?? [], depth + 1, [...blockPath, "catch"]);
      }
    };
    visit(project.root, 1, ["root"]);
    project.modules.forEach((module, index) =>
      visit(module.blocks, 1, ["modules", index, "blocks"]),
    );
    if (count > 120) {
      ctx.addIssue({
        code: "custom",
        path: ["root"],
        message: "Project exceeds the 120-block limit",
      });
    }
    for (const module of project.modules) {
      if (new Set(module.params ?? []).size !== (module.params ?? []).length) {
        ctx.addIssue({
          code: "custom",
          path: ["modules"],
          message: "Module parameters must be unique",
        });
      }
    }
  });

export const aiRewriteResponseSchema = z
  .object({
    project: aiProjectSchema,
    summary: z.string().trim().min(1).max(240),
  })
  .strict();

export type AiProject = z.infer<typeof aiProjectSchema>;
export type AiRewriteResponse = z.infer<typeof aiRewriteResponseSchema>;

export function parseAiRewriteContent(text: string): AiRewriteResponse {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced?.[1] ?? trimmed;
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    if (first < 0 || last <= first) throw new Error("AI 返回内容不是有效 JSON");
    try {
      parsed = JSON.parse(candidate.slice(first, last + 1));
    } catch {
      throw new Error("AI 返回内容不是有效 JSON");
    }
  }
  const result = aiRewriteResponseSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `AI 输出未通过 Block DSL 安全校验：${result.error.issues[0]?.message ?? "结构不匹配"}`,
    );
  }
  return result.data;
}
