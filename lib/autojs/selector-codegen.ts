import type { Block, BlockType } from "./models";
import type { UiNode } from "../mcp/ui-tree";

export type SelectorKey =
  | "id"
  | "idEndsWith"
  | "idMatches"
  | "idMatch"
  | "text"
  | "textContains"
  | "textMatch"
  | "desc"
  | "descContains"
  | "descMatch"
  | "content"
  | "contentContains"
  | "className"
  | "depth"
  | "indexInParent";
export type SelectorCond = { key: SelectorKey; value: string | number };
export type SelectorSpec = SelectorCond[];

export type SelectorStrategy = "id" | "text" | "desc" | "contains" | "structure" | "bounds";

export type SelectorCandidate = {
  spec: SelectorSpec;
  expr: string;
  label: string;
  strategy: SelectorStrategy;
  compass?: string;
  localCount: number;
  deviceCount?: number;
  score: number;
  warnings: string[];
  point?: [number, number];
};

export type InspectorAction =
  | "click"
  | "longClick"
  | "setText"
  | "scrollForward"
  | "scrollBackward"
  | "waitFor"
  | "exists"
  | "clickPoint"
  | "swipe";

export type ActionOptions = { text?: string; timeout?: number; node?: UiNode };

const q = (s: string) => JSON.stringify(s);
const REGEX_META = /[.*+?^${}()|[\]\\]/g;
export const escapeRegex = (s: string) => s.replace(REGEX_META, "\\$&");
export const shortId = (id: string) => id.slice(id.lastIndexOf("/") + 1);
export const shortClass = (c: string) => c.slice(c.lastIndexOf(".") + 1) || "View";

const VOLATILE_RE = /^[\s¥$￥+\-]*\d[\d,.:/\s]*(?:[s秒%元分万]|min)?$/i;
const OPAQUE_ID_RE = /(?:[0-9a-f]{8,}|\d{4,}|_[a-z0-9]{1,2}$)/i;
const LONG_TEXT = 36;

export function isVolatileText(s: string): boolean {
  const t = s.trim();
  return t.length > 0 && VOLATILE_RE.test(t);
}

export function stableSnippet(raw: string, maxLen = 24): string {
  const lines = raw
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const chosen = lines.find((l) => l.length >= 2) ?? lines[0] ?? raw.trim();
  return chosen.slice(0, maxLen).trimEnd();
}

function condMatches(c: SelectorCond, n: UiNode): boolean {
  const v = c.value;
  switch (c.key) {
    case "id":
      return n.id === v || (typeof v === "string" && !v.includes(":") && shortId(n.id) === v);
    case "idEndsWith":
      return String(v) !== "" && n.id.endsWith(String(v));
    case "idMatches":
      try {
        return new RegExp(`^(?:${String(v)})$`).test(n.id);
      } catch {
        return false;
      }
    case "idMatch":
      try {
        return new RegExp(String(v)).test(n.id);
      } catch {
        return false;
      }
    case "text":
      return n.text === v;
    case "textContains":
      return String(v) !== "" && n.text.includes(String(v));
    case "textMatch":
      try {
        return new RegExp(String(v)).test(n.text);
      } catch {
        return false;
      }
    case "desc":
      return n.desc === v;
    case "descContains":
      return String(v) !== "" && n.desc.includes(String(v));
    case "descMatch":
      try {
        return new RegExp(String(v)).test(n.desc);
      } catch {
        return false;
      }
    case "content":
      return n.text === v || n.desc === v;
    case "contentContains":
      return String(v) !== "" && (n.text.includes(String(v)) || n.desc.includes(String(v)));
    case "className":
      return n.className === v || shortClass(n.className) === v;
    case "depth":
      return n.depth === v;
    case "indexInParent":
      return n.indexInParent === v;
  }
}

export function matchLocal(spec: SelectorSpec, all: UiNode[]): UiNode[] {
  if (!spec.length) return [];
  return all.filter((n) => spec.every((c) => condMatches(c, n)));
}

export function selectorToExpr(spec: SelectorSpec): string {
  return spec
    .map((c) => `${c.key}(${typeof c.value === "number" ? c.value : q(c.value)})`)
    .join(".");
}

export function selectorToMcpJson(spec: SelectorSpec): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const c of spec) out[c.key] = c.value;
  return out;
}

export function clickableCompass(target: UiNode, all: UiNode[], maxSteps = 8): string {
  if (target.clickable) return "";
  let p = target.parentIndex;
  const seen = new Set<number>();
  for (let steps = 1; p >= 0 && p < all.length && !seen.has(p) && steps <= maxSteps; steps++) {
    seen.add(p);
    if (all[p].clickable) return `p${steps}`;
    p = all[p].parentIndex;
  }
  return "";
}

export function availableActions(node: UiNode): InspectorAction[] {
  const out: InspectorAction[] = ["click"];
  if (node.longClickable) out.push("longClick");
  if (node.editable) out.push("setText");
  if (node.scrollable) out.push("scrollForward", "scrollBackward", "swipe");
  out.push("waitFor", "exists", "clickPoint");
  return out;
}

function center(node: UiNode): [number, number] {
  const b = node.bounds;
  const w = b.right - b.left;
  const h = b.bottom - b.top;
  if (w > 0 && h > 0)
    return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2)];
  return node.center;
}

export function boundsCandidate(node: UiNode): SelectorCandidate {
  const [x, y] = center(node);
  return {
    spec: [],
    expr: `click(${x}, ${y})`,
    label: `坐标 (${x}, ${y})`,
    strategy: "bounds",
    localCount: 1,
    score: 40,
    warnings: ["坐标依赖分辨率与布局，界面变化后可能失效"],
    point: [x, y],
  };
}

/** Selector candidates for a node, sorted by stability score (desc). */
export function proposeSelectors(target: UiNode, all: UiNode[]): SelectorCandidate[] {
  const compass = clickableCompass(target, all);
  const drafts: {
    spec: SelectorSpec;
    label: string;
    strategy: SelectorStrategy;
    base: number;
    warnings: string[];
  }[] = [];
  const cls: SelectorCond = { key: "className", value: target.className };

  if (target.id) {
    const opaque = OPAQUE_ID_RE.test(shortId(target.id));
    drafts.push({
      spec: [{ key: "id", value: target.id }],
      label: "ID",
      strategy: "id",
      base: opaque ? 85 : 100,
      warnings: opaque ? ["ID 疑似混淆/动态生成"] : [],
    });
    if (target.id.includes("/")) {
      drafts.push({
        spec: [{ key: "idMatches", value: `.*/${escapeRegex(shortId(target.id))}` }],
        label: "ID 正则",
        strategy: "id",
        base: (opaque ? 85 : 100) - 8,
        warnings: [],
      });
    }
  }
  const addTextLike = (raw: string, kind: "text" | "desc") => {
    if (!raw.trim()) return;
    const volatile = isVolatileText(raw);
    const warn = volatile ? ["内容可能随时间变化（数字/计数/价格）"] : [];
    const pen = volatile ? 15 : 0;
    const long = raw.length > LONG_TEXT || /[\r\n]/.test(raw);
    const label = kind === "text" ? "文本" : "描述";
    if (!long) {
      if (kind === "text" && target.className) {
        drafts.push({
          spec: [{ key: "text", value: raw }, cls],
          label: "文本 + 类名",
          strategy: "text",
          base: 90 - pen,
          warnings: warn,
        });
      }
      drafts.push({
        spec: [{ key: kind, value: raw }],
        label,
        strategy: kind,
        base: (kind === "text" ? 88 : 86) - pen,
        warnings: warn,
      });
    }
    const snip = stableSnippet(raw);
    if (snip && (long || snip !== raw)) {
      drafts.push({
        spec: [{ key: kind === "text" ? "textContains" : "descContains", value: snip }],
        label: `${label}包含`,
        strategy: "contains",
        base: 84 - pen,
        warnings: warn,
      });
    }
  };
  addTextLike(target.text, "text");
  addTextLike(target.desc, "desc");
  if (target.className) {
    const structure: SelectorSpec = [cls, { key: "depth", value: target.depth }];
    if (target.indexInParent >= 0)
      structure.push({ key: "indexInParent", value: target.indexInParent });
    drafts.push({
      spec: structure,
      label: "结构（类名+深度+序号）",
      strategy: "structure",
      base: 55,
      warnings: ["结构定位易受布局改版影响"],
    });
  }

  const out: SelectorCandidate[] = [];
  const seen = new Set<string>();
  for (const d of drafts) {
    let spec = d.spec;
    let score = d.base;
    const warnings = [...d.warnings];
    let count = matchLocal(spec, all).length;
    if (
      count > 1 &&
      d.strategy !== "structure" &&
      target.className &&
      !spec.some((c) => c.key === "className")
    ) {
      spec = [...spec, cls];
      score -= 5;
      count = matchLocal(spec, all).length;
    }
    if (count > 1 && d.strategy !== "structure" && !spec.some((c) => c.key === "depth")) {
      spec = [...spec, { key: "depth", value: target.depth }];
      score -= 5;
      count = matchLocal(spec, all).length;
    }
    if (count !== 1) {
      score -= 20;
      warnings.push(count === 0 ? "当前快照中未命中" : `当前界面有 ${count} 处匹配，不唯一`);
    }
    if (compass) {
      score -= 5;
      warnings.push(`自身不可点击，将上溯 ${compass} 至可点击父节点`);
    }
    const expr = selectorToExpr(spec);
    if (seen.has(expr)) continue;
    seen.add(expr);
    if (score < 60) warnings.push("稳定性较低");
    out.push({
      spec,
      expr,
      label: d.label,
      strategy: d.strategy,
      compass: compass || undefined,
      localCount: count,
      score: Math.max(0, Math.min(100, score)),
      warnings,
    });
  }
  out.push(boundsCandidate(target));
  return out.sort((a, b) => b.score - a.score);
}

/** Apply device ui_find count; device result wins for uniqueness. */
export function withDeviceCount(
  c: SelectorCandidate,
  deviceCount: number | null,
): SelectorCandidate {
  if (deviceCount === null || c.strategy === "bounds") return c;
  const next = { ...c, deviceCount, warnings: [...c.warnings] };
  if (deviceCount !== 1 && c.localCount === 1) {
    next.score = Math.max(0, c.score - 20);
    next.warnings.push(deviceCount === 0 ? "设备上未命中" : `设备上有 ${deviceCount} 处匹配`);
  }
  return next;
}

function pointOf(c: SelectorCandidate, node?: UiNode): [number, number] {
  if (c.point) return c.point;
  if (node) return center(node);
  return [540, 1200];
}

function swipeOf(node?: UiNode, backward = false): [number, number, number, number] {
  const b = node?.bounds ?? { left: 0, top: 600, right: 1080, bottom: 1800 };
  const x = Math.round((b.left + b.right) / 2);
  const h = b.bottom - b.top;
  const y1 = Math.round(b.top + h * 0.75);
  const y2 = Math.round(b.top + h * 0.25);
  return backward ? [x, y2, x, y1] : [x, y1, x, y2];
}

export function generateActionCode(
  c: SelectorCandidate,
  action: InspectorAction,
  opts: ActionOptions = {},
): string {
  const t = Math.max(0, Math.round(opts.timeout ?? 3000));
  if (action === "clickPoint" || c.strategy === "bounds" || !c.spec.length) {
    if (action === "swipe" || action === "scrollForward" || action === "scrollBackward") {
      const [x1, y1, x2, y2] = swipeOf(opts.node, action === "scrollBackward");
      return `swipe(${x1}, ${y1}, ${x2}, ${y2}, 450);`;
    }
    if (action === "longClick") {
      const [x, y] = pointOf(c, opts.node);
      return `longClick(${x}, ${y});`;
    }
    const [x, y] = pointOf(c, opts.node);
    return `click(${x}, ${y});`;
  }
  if (action === "swipe") {
    const [x1, y1, x2, y2] = swipeOf(opts.node);
    return `swipe(${x1}, ${y1}, ${x2}, ${y2}, 450);`;
  }
  const sel = c.expr;
  if (action === "waitFor") {
    const wt = Math.max(0, Math.round(opts.timeout ?? 5000));
    return `var w = ${sel}.findOne(${wt});\nif (!w) toastLog(${q("未找到控件：" + sel)});`;
  }
  if (action === "exists") return `if (${sel}.exists()) {\n  // TODO\n}`;
  const target =
    c.compass && (action === "click" || action === "longClick")
      ? `w.compass(${q(c.compass)})`
      : "w";
  let call: string;
  switch (action) {
    case "click":
      call = "click()";
      break;
    case "longClick":
      call = "longClick()";
      break;
    case "setText":
      call = `setText(${q(opts.text ?? "")})`;
      break;
    case "scrollForward":
      call = "scrollForward()";
      break;
    case "scrollBackward":
      call = "scrollBackward()";
      break;
    default:
      call = "click()";
  }
  if (target === "w") return `var w = ${sel}.findOne(${t});\nif (w) w.${call};`;
  return `var w = ${sel}.findOne(${t});\nvar k = w && ${target};\nif (k) k.${call};`;
}

function singleSimple(
  c: SelectorCandidate,
): { key: "id" | "text" | "desc"; value: string } | undefined {
  if (c.compass || c.spec.length !== 1) return undefined;
  const [s] = c.spec;
  if ((s.key === "id" || s.key === "text" || s.key === "desc") && typeof s.value === "string")
    return { key: s.key, value: s.value };
  return undefined;
}

export function toBlock(
  c: SelectorCandidate,
  action: InspectorAction,
  opts: ActionOptions = {},
): { type: BlockType; params: NonNullable<Block["params"]> } {
  const timeout = Math.max(0, Math.round(opts.timeout ?? (action === "waitFor" ? 5000 : 3000)));
  if (action === "clickPoint" || (c.strategy === "bounds" && action === "click")) {
    const [x, y] = pointOf(c, opts.node);
    return { type: "clickPoint", params: { x, y } };
  }
  if (action === "swipe") {
    const [x1, y1, x2, y2] = swipeOf(opts.node);
    return { type: "swipe", params: { x1, y1, x2, y2, duration: 450 } };
  }
  const simple = singleSimple(c);
  if (simple && action === "click")
    return { type: "clickSelector", params: { [simple.key]: simple.value, timeout } };
  if (simple && action === "waitFor")
    return { type: "waitForElement", params: { [simple.key]: simple.value, timeout } };
  if (simple && action === "setText") {
    if (simple.key === "id")
      return { type: "inputText", params: { id: simple.value, text: opts.text ?? "", timeout } };
    if (simple.key === "desc")
      return { type: "inputText", params: { desc: simple.value, text: opts.text ?? "", timeout } };
    return {
      type: "inputText",
      params: { targetText: simple.value, text: opts.text ?? "", timeout },
    };
  }
  return { type: "rawJs", params: { code: generateActionCode(c, action, { ...opts, timeout }) } };
}
