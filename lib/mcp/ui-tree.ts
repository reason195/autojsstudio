import { isRecord } from "../shared/guards";
import {
  buildScriptRunArguments,
  findRunnableScriptTool,
  McpClientError,
  type McpTool,
} from "./client";
import { parseToolResultText } from "./device-info";
import { classifyToolFailure } from "./error-codes";
import type { McpSession } from "./session";

export type UiBounds = { left: number; top: number; right: number; bottom: number };

export type UiNode = {
  key: string;
  index: number;
  parentIndex: number;
  depth: number;
  indexInParent: number;
  childCount: number;
  className: string;
  packageName?: string;
  text: string;
  desc: string;
  id: string;
  bounds: UiBounds;
  center: [number, number];
  clickable: boolean;
  longClickable: boolean;
  editable: boolean;
  scrollable: boolean;
  checkable: boolean;
  checked: boolean;
  enabled: boolean;
  visible: boolean;
  focused: boolean;
  selected: boolean;
  ref?: string;
};

export type UiTreeSource = "ui_dump" | "script" | "uiautomator";

export type UiScreenshot = { uri: string; width: number; height: number };

export type UiSnapshot = {
  nodes: UiNode[];
  window?: { packageName?: string; activity?: string; bounds?: UiBounds };
  screen: { width: number; height: number };
  screenshot?: UiScreenshot;
  source: UiTreeSource;
  truncated: boolean;
  capturedAt: number;
  signature: string;
};

export type UiTreeErrorCode =
  | "NO_TOOL"
  | "ACCESSIBILITY_OFF"
  | "PAIRING_REQUIRED"
  | "TOOL_DISABLED"
  | "RATE_LIMIT"
  | "CONSENT_COOLDOWN"
  | "PARSE"
  | "TIMEOUT"
  | "UNKNOWN";

export class UiTreeError extends Error {
  code: UiTreeErrorCode;
  constructor(message: string, code: UiTreeErrorCode = "UNKNOWN") {
    super(message);
    this.name = "UiTreeError";
    this.code = code;
  }
}

export type ReadUiTreeOptions = {
  maxDepth?: number;
  maxNodes?: number;
  /** 截断后走脚本重抓时的节点上限（ui_dump 上限 400，脚本可到 2000）。 */
  scriptMaxNodes?: number;
  visibleOnly?: boolean;
  withScreenshot?: boolean;
  allowUiautomator?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
};

const DUMP_RE = /^ui_dump$/i;
const FIND_RE = /^ui_find$/i;
const CAPTURE_RE = /^(?:screen_capture|screenshot|capture_screen)$/i;
export const UITREE_BEGIN = "__UITREE__";
export const UITREE_END = "__END__";

const findTool = (tools: McpTool[], re: RegExp) => tools.find((t) => re.test(t.name));

export function canReadUiTree(tools: McpTool[]): {
  dump: boolean;
  script: boolean;
  screenshot: boolean;
} {
  return {
    dump: Boolean(findTool(tools, DUMP_RE)),
    script: Boolean(findRunnableScriptTool(tools)),
    screenshot: Boolean(findTool(tools, CAPTURE_RE)),
  };
}

// ---------- pure helpers ----------

const str = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
const int = (v: unknown, d = 0): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n) : d;
};
const bool = (v: unknown, d = false): boolean =>
  typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : d;

function parseBounds(raw: unknown): UiBounds {
  if (isRecord(raw)) {
    return {
      left: int(raw.left),
      top: int(raw.top),
      right: int(raw.right),
      bottom: int(raw.bottom),
    };
  }
  if (Array.isArray(raw) && raw.length >= 4) {
    return { left: int(raw[0]), top: int(raw[1]), right: int(raw[2]), bottom: int(raw[3]) };
  }
  if (typeof raw === "string") {
    const m = raw.match(/\[?(-?\d+),\s*(-?\d+)\]?\s*\[?(-?\d+),\s*(-?\d+)\]?/);
    if (m) return { left: +m[1], top: +m[2], right: +m[3], bottom: +m[4] };
  }
  return { left: 0, top: 0, right: 0, bottom: 0 };
}

export function normalizeUiNode(raw: unknown, index: number): UiNode {
  const r = isRecord(raw) ? raw : {};
  const bounds = parseBounds(r.bounds);
  const c = Array.isArray(r.center) ? r.center : undefined;
  const center: [number, number] = [
    c ? int(c[0]) : Math.round((bounds.left + bounds.right) / 2),
    c ? int(c[1]) : Math.round((bounds.top + bounds.bottom) / 2),
  ];
  const desc =
    str(r.desc) || str(r.contentDescription) || str(r.description) || str(r["content-desc"]);
  const id = str(r.id) || str(r.resourceId) || str(r["resource-id"]);
  const className = str(r.className) || str(r.class);
  const pkg = str(r.packageName) || str(r.package);
  const node: UiNode = {
    key: String(index),
    index,
    parentIndex: int(r.parentIndex, -1),
    depth: int(r.depth),
    indexInParent: int(r.index ?? r.indexInParent, -1),
    childCount: int(r.childCount),
    className,
    text: str(r.text),
    desc,
    id,
    bounds,
    center,
    clickable: bool(r.clickable),
    longClickable: bool(r.longClickable ?? r["long-clickable"]),
    editable: bool(r.editable) || /EditText/.test(className),
    scrollable: bool(r.scrollable),
    checkable: bool(r.checkable),
    checked: bool(r.checked),
    enabled: bool(r.enabled, true),
    visible: bool(r.visible ?? r.visibleToUser, true),
    focused: bool(r.focused),
    selected: bool(r.selected),
  };
  if (pkg) node.packageName = pkg;
  if (typeof r.ref === "string" || typeof r.ref === "number") node.ref = String(r.ref);
  return node;
}

/** Rebuild parentIndex from a pre-order list using depth. */
export function linkParentsByDepth(nodes: UiNode[]): UiNode[] {
  const out = nodes.map((n, i) => ({ ...n, index: i, key: String(i), parentIndex: -1 }));
  const stack: number[] = [];
  const childSeen = new Map<number, number>();
  for (let i = 0; i < out.length; i++) {
    while (stack.length && out[stack[stack.length - 1]].depth >= out[i].depth) stack.pop();
    if (stack.length) {
      const p = stack[stack.length - 1];
      out[i].parentIndex = p;
      const pos = childSeen.get(p) ?? 0;
      childSeen.set(p, pos + 1);
      if (out[i].indexInParent < 0) out[i].indexInParent = pos;
    }
    stack.push(i);
  }
  for (let i = 0; i < out.length; i++) {
    const kids = childSeen.get(i) ?? 0;
    if (kids > out[i].childCount) out[i].childCount = kids;
  }
  return out;
}

function flattenRecursive(
  root: unknown,
  depth: number,
  idx: number,
  out: unknown[],
  max: number,
): void {
  if (!isRecord(root) || out.length >= max) return;
  const { children, ...rest } = root;
  out.push({ ...rest, depth: rest.depth ?? depth, index: rest.index ?? idx });
  if (Array.isArray(children))
    children.forEach((c, i) => flattenRecursive(c, depth + 1, i, out, max));
}

function tryJson(text: string): unknown {
  const t = text.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return undefined;
  try {
    return JSON.parse(t) as unknown;
  } catch {
    return undefined;
  }
}

/** Extract the JSON between __UITREE__ … __END__ markers. */
export function extractMarkedPayload(text: string): unknown {
  const start = text.lastIndexOf(UITREE_BEGIN);
  if (start < 0) return undefined;
  const end = text.lastIndexOf(UITREE_END);
  if (end < start + UITREE_BEGIN.length) return undefined;
  return tryJson(text.slice(start + UITREE_BEGIN.length, end));
}

function unwrapPayload(result: unknown): unknown {
  if (isRecord(result)) {
    if (isRecord(result.structuredContent)) return result.structuredContent;
    if (Array.isArray(result.nodes) || isRecord(result.root) || Array.isArray(result.children))
      return result;
  }
  if (Array.isArray(result)) return { nodes: result };
  const text = parseToolResultText(result);
  if (text) {
    const marked = extractMarkedPayload(text);
    if (marked !== undefined) return marked;
    const parsed = tryJson(text);
    if (parsed !== undefined) return Array.isArray(parsed) ? { nodes: parsed } : parsed;
    if (/<hierarchy[\s>]/.test(text)) return { xml: text };
    if (/^\s*#n\d+\s+\S+/m.test(text)) return { compactText: text };
  }
  return result;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function computeSignature(nodes: UiNode[], window?: UiSnapshot["window"]): string {
  const head = nodes
    .slice(0, 20)
    .map((n) => n.className)
    .join("|");
  return `${window?.packageName ?? ""}/${window?.activity ?? ""}#${nodes.length}:${hash(head)}`;
}

/** Parse uiautomator XML dump into raw node records (pre-order). */
export function parseUiautomatorXml(xml: string, maxNodes = 400): unknown[] {
  const out: unknown[] = [];
  let depth = -1;
  const tagRe = /<(\/?)node\b([^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  const decode = (s: string) =>
    s
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#10;/g, "\n")
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");
  while ((m = tagRe.exec(xml))) {
    if (m[1]) {
      depth--;
      continue;
    }
    depth++;
    if (out.length < maxNodes) {
      const attrs: Record<string, string> = {};
      for (const a of m[2].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = decode(a[2]);
      out.push({
        depth,
        index: attrs.index,
        className: attrs.class,
        packageName: attrs.package,
        text: attrs.text,
        desc: attrs["content-desc"],
        id: attrs["resource-id"],
        bounds: attrs.bounds,
        clickable: attrs.clickable,
        longClickable: attrs["long-clickable"],
        scrollable: attrs.scrollable,
        checkable: attrs.checkable,
        checked: attrs.checked,
        enabled: attrs.enabled,
        focused: attrs.focused,
        selected: attrs.selected,
        editable: /EditText/.test(attrs.class ?? ""),
      });
    }
    if (m[3]) depth--;
  }
  return out;
}

const COMPACT_HEADER_WIN_RE = /window:\s*([^\s/]+)\/([^\s]+)/;
const COMPACT_DUMP_LINE_RE = /^(\s*)(#n\d+)\s+(\S+)(.*)$/;
const COMPACT_TEXT_RE = /(?<!=)"((?:\\.|[^"\\])*)"(?=\s|$)/;
const COMPACT_DESC_RE = /\bdesc="((?:\\.|[^"\\])*)"/;
const COMPACT_ID_RE = /\bid=(\S+)/;
const COMPACT_BOUNDS_RE = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/;
const COMPACT_CENTER_RE = /\bc=\((-?\d+),(-?\d+)\)/;

function unescapeCompactQuoted(raw: string): string {
  return raw.replace(/\\(["\\])/g, "$1").replace(/\\n/g, "\n");
}

/** Parse AutoJs6 MCP Server v1.4.0 compact `ui_dump(format="text")` output. */
export function parseCompactUiDumpText(
  text: string,
  maxNodes = 400,
): { nodes: unknown[]; window?: { packageName?: string; activity?: string } } {
  const out: unknown[] = [];
  let pkg: string | undefined;
  let activity: string | undefined;

  for (const line of text.split(/\r?\n/)) {
    if (!pkg) {
      const winMatch = COMPACT_HEADER_WIN_RE.exec(line);
      if (winMatch) {
        pkg = winMatch[1];
        activity = winMatch[2];
        continue;
      }
    }
    if (out.length >= maxNodes) break;
    const m = COMPACT_DUMP_LINE_RE.exec(line);
    if (!m) continue;
    const indent = m[1].length;
    const ref = m[2];
    const className = m[3];
    const rest = m[4] ?? "";
    const textMatch = COMPACT_TEXT_RE.exec(rest);
    const descMatch = COMPACT_DESC_RE.exec(rest);
    const idMatch = COMPACT_ID_RE.exec(rest);
    const boundsMatch = COMPACT_BOUNDS_RE.exec(rest);
    const centerMatch = COMPACT_CENTER_RE.exec(rest);
    const flags = new Set(rest.split(/\s+/).filter(Boolean));
    out.push({
      ref,
      depth: Math.floor(indent / 2),
      className,
      packageName: pkg,
      text: textMatch ? unescapeCompactQuoted(textMatch[1]) : "",
      desc: descMatch ? unescapeCompactQuoted(descMatch[1]) : "",
      id: idMatch ? idMatch[1] : "",
      bounds: boundsMatch
        ? {
            left: Number(boundsMatch[1]),
            top: Number(boundsMatch[2]),
            right: Number(boundsMatch[3]),
            bottom: Number(boundsMatch[4]),
          }
        : undefined,
      center: centerMatch ? [Number(centerMatch[1]), Number(centerMatch[2])] : undefined,
      clickable: flags.has("clickable") || flags.has("click"),
      longClickable: flags.has("longClickable") || flags.has("long-clickable"),
      editable: flags.has("editable") || /EditText/.test(className),
      scrollable: flags.has("scrollable") || flags.has("scroll"),
      checkable: flags.has("checkable"),
      checked: flags.has("checked"),
      enabled: !flags.has("disabled"),
      visible: !flags.has("hidden") && !flags.has("invisible"),
      focused: flags.has("focused"),
      selected: flags.has("selected"),
    });
  }

  return {
    nodes: out,
    window: pkg || activity ? { packageName: pkg, activity } : undefined,
  };
}

export type ParsedUiTree = Omit<UiSnapshot, "screenshot" | "source" | "capturedAt">;

/** Accepts flat `nodes`, recursive `children`/`root`, MCP content text with embedded JSON, compact text dump, marked script output or uiautomator XML. */
export function parseUiDumpResult(result: unknown, maxNodes = 2000): ParsedUiTree {
  const payload = unwrapPayload(result);
  if (!isRecord(payload)) throw new UiTreeError("控件树返回内容无法解析。", "PARSE");
  if (typeof payload.error === "string" && !payload.nodes) {
    const code: UiTreeErrorCode = /accessib|无障碍/i.test(payload.error)
      ? "ACCESSIBILITY_OFF"
      : "UNKNOWN";
    throw new UiTreeError(payload.error, code);
  }
  let rawNodes: unknown[];
  let compactWindow: { packageName?: string; activity?: string } | undefined;
  if (typeof payload.xml === "string") rawNodes = parseUiautomatorXml(payload.xml, maxNodes);
  else if (typeof payload.compactText === "string") {
    const parsedCompact = parseCompactUiDumpText(payload.compactText, maxNodes);
    rawNodes = parsedCompact.nodes;
    compactWindow = parsedCompact.window;
  } else if (Array.isArray(payload.nodes)) {
    const flat = payload.nodes.some((n) => isRecord(n) && Array.isArray(n.children));
    rawNodes = [];
    if (flat) payload.nodes.forEach((n, i) => flattenRecursive(n, 0, i, rawNodes, maxNodes));
    else rawNodes = payload.nodes.slice(0, maxNodes);
  } else if (isRecord(payload.root)) {
    rawNodes = [];
    flattenRecursive(payload.root, 0, 0, rawNodes, maxNodes);
  } else if (Array.isArray(payload.children) || typeof payload.className === "string") {
    rawNodes = [];
    flattenRecursive(payload, 0, 0, rawNodes, maxNodes);
  } else {
    throw new UiTreeError("控件树返回内容缺少 nodes。", "PARSE");
  }
  const nodes = linkParentsByDepth(rawNodes.map((n, i) => normalizeUiNode(n, i)));
  const win = isRecord(payload.window) ? payload.window : {};
  const window: UiSnapshot["window"] = {
    packageName:
      str(win.packageName) ||
      str(payload.packageName) ||
      compactWindow?.packageName ||
      nodes[0]?.packageName ||
      undefined,
    activity: str(win.activity) || str(payload.activity) || compactWindow?.activity || undefined,
    bounds: isRecord(win.bounds) ? parseBounds(win.bounds) : undefined,
  };
  const sc = isRecord(payload.screen) ? payload.screen : {};
  let width = int(sc.width ?? payload.width ?? payload.screenWidth);
  let height = int(sc.height ?? payload.height ?? payload.screenHeight);
  if (!width || !height) {
    for (const n of nodes) {
      width = Math.max(width, n.bounds.right);
      height = Math.max(height, n.bounds.bottom);
    }
  }
  return {
    nodes,
    window,
    screen: { width, height },
    truncated: bool(payload.truncated) || rawNodes.length >= maxNodes,
    signature: computeSignature(nodes, window),
  };
}

/** Rhino-compatible ES5 script that walks auto.root and prints a marked JSON payload. */
export function buildUiTreeScript(opts: ReadUiTreeOptions = {}): string {
  const max = clamp(opts.maxNodes ?? 400, 1, 2000);
  const maxd = clamp(opts.maxDepth ?? 32, 1, 64);
  const visibleOnly = opts.visibleOnly !== false;
  return [
    `var out = [], MAX = ${max}, MAXD = ${maxd}, VISIBLE_ONLY = ${visibleOnly};`,
    "function s(v) { return v === null || v === undefined ? '' : String(v); }",
    "function walk(n, d, idx) {",
    "  if (!n || out.length >= MAX || d > MAXD) return;",
    "  var vis = n.visibleToUser();",
    "  if (VISIBLE_ONLY && !vis && d > 0) return;",
    "  var b = n.bounds();",
    "  if (!b) return;",
    "  out.push({ depth: d, index: idx, childCount: n.childCount(), className: s(n.className()),",
    "    text: s(n.text()), desc: s(n.desc()), id: s(n.id()), packageName: s(n.packageName()),",
    "    bounds: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },",
    "    clickable: n.clickable(), longClickable: n.longClickable(), editable: n.editable(),",
    "    scrollable: n.scrollable(), checkable: n.checkable(), checked: n.checked(),",
    "    enabled: n.enabled(), visible: vis, focused: n.focused(), selected: n.selected() });",
    "  for (var i = 0; i < n.childCount(); i++) walk(n.child(i), d + 1, i);",
    "}",
    "var root = auto.service ? auto.root : null;",
    "if (!root) { console.log('" +
      UITREE_BEGIN +
      "' + JSON.stringify({ error: auto.service ? 'accessibility root unavailable' : 'accessibility service not enabled' }) + '" +
      UITREE_END +
      "'); }",
    "else {",
    "  walk(root, 0, 0);",
    "  var dm = context.getResources().getDisplayMetrics();",
    "  var payload = JSON.stringify({ screen: { width: device.width || dm.widthPixels, height: device.height || dm.heightPixels },",
    "    window: { packageName: s(currentPackage()), activity: s(currentActivity()) }, truncated: out.length >= MAX, nodes: out });",
    `  console.log("${UITREE_BEGIN}" + payload + "${UITREE_END}");`,
    "}",
  ].join("\n");
}

/** Script that runs `uiautomator dump` via shell and prints the XML between markers. Opt-in only (Flyme kills uiautomator). */
export function buildUiautomatorScript(): string {
  return [
    "var p = '/sdcard/.autojsstudio_ui.xml';",
    "var r = shell('uiautomator dump ' + p, false);",
    "var xml = files.exists(p) ? files.read(p) : '';",
    "var size = { width: device.width, height: device.height };",
    "if (!xml) console.log('" +
      UITREE_BEGIN +
      "' + JSON.stringify({ error: 'uiautomator dump failed: ' + (r && r.error) }) + '" +
      UITREE_END +
      "');",
    "else console.log('" +
      UITREE_BEGIN +
      "' + JSON.stringify({ screen: size, xml: xml }) + '" +
      UITREE_END +
      "');",
  ].join("\n");
}

function area(b: UiBounds): number {
  return Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
}

function isLocatableNode(node: UiNode): boolean {
  return node.clickable || Boolean(node.text.trim() || node.desc.trim());
}

/**
 * 返回坐标 (x, y) 命中的所有可见候选节点，按相关性从高到低排序：
 * 1) 带文案/可点击节点优先；2) 包围盒面积更小（更精确）优先；3) 层级更深优先。
 */
export function findNodesAtPoint(nodes: UiNode[], x: number, y: number): UiNode[] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
  const hits: UiNode[] = [];
  for (const n of nodes) {
    const b = n.bounds;
    if (!n.visible || area(b) <= 0) continue;
    if (x < b.left || x >= b.right || y < b.top || y >= b.bottom) continue;
    hits.push(n);
  }
  return hits.sort((a, b) => {
    const locA = isLocatableNode(a);
    const locB = isLocatableNode(b);
    if (locA !== locB) return locA ? -1 : 1;
    const areaDiff = area(a.bounds) - area(b.bounds);
    if (areaDiff !== 0) return areaDiff;
    const depthDiff = b.depth - a.depth;
    if (depthDiff !== 0) return depthDiff;
    return b.index - a.index;
  });
}

/** 命中点上的可定位节点（优先文案/可点击），同层再取面积最小、层级最深的那一个。 */
export function findNodeAtPoint(nodes: UiNode[], x: number, y: number): UiNode | undefined {
  return findNodesAtPoint(nodes, x, y)[0];
}

export function getAncestors(nodes: UiNode[], node: UiNode): UiNode[] {
  const out: UiNode[] = [];
  const seen = new Set<number>();
  let p = node.parentIndex;
  while (p >= 0 && p < nodes.length && !seen.has(p)) {
    seen.add(p);
    out.push(nodes[p]);
    p = nodes[p].parentIndex;
  }
  return out;
}

function resolveScreenArea(nodes: UiNode[], screen?: { width: number; height: number }): number {
  if (screen && screen.width > 0 && screen.height > 0) {
    return screen.width * screen.height;
  }
  const rootArea = nodes[0] ? area(nodes[0].bounds) : 0;
  return Math.max(1080 * 2400, rootArea);
}

function nearlySameBounds(a: UiBounds, b: UiBounds, tol = 8): boolean {
  return (
    Math.abs(a.left - b.left) <= tol &&
    Math.abs(a.top - b.top) <= tol &&
    Math.abs(a.right - b.right) <= tol &&
    Math.abs(a.bottom - b.bottom) <= tol
  );
}

function isBlankHugeShell(node: UiNode, screenArea: number): boolean {
  return (
    !node.text.trim() &&
    !node.desc.trim() &&
    !node.editable &&
    area(node.bounds) >= screenArea * 0.55
  );
}

function hasSemanticText(node: UiNode): boolean {
  return Boolean(node.text.trim() || node.desc.trim());
}

/** Collect visible descendants of `ancestor` within `maxDepthOffset` depth levels. */
export function getDescendants(nodes: UiNode[], ancestor: UiNode, maxDepthOffset = 4): UiNode[] {
  const out: UiNode[] = [];
  const targetIdx = ancestor.index;
  for (const n of nodes) {
    if (n.index === targetIdx || !n.visible || area(n.bounds) <= 0) continue;
    if (n.depth <= ancestor.depth || n.depth > ancestor.depth + maxDepthOffset) continue;
    let p = n.parentIndex;
    let steps = 0;
    const seen = new Set<number>();
    while (p >= 0 && p < nodes.length && steps <= maxDepthOffset && !seen.has(p)) {
      if (p === targetIdx) {
        out.push(n);
        break;
      }
      seen.add(p);
      p = nodes[p].parentIndex;
      steps++;
    }
  }
  return out;
}

/**
 * Builds a clean, lineage-only candidate chain around `target` (up to 5 nodes):
 * representative child labels (when target is an unlabeled card) -> target itself ->
 * meaningful non-duplicate ancestors. Completely excludes unrelated sibling/background layers.
 */
export function buildNodeLineage(
  nodes: UiNode[],
  target: UiNode,
  screen?: { width: number; height: number },
): UiNode[] {
  const screenArea = resolveScreenArea(nodes, screen);
  const chain: UiNode[] = [];
  const seenIdx = new Set<number>();
  const pushUnique = (item: UiNode) => {
    if (seenIdx.has(item.index)) return;
    seenIdx.add(item.index);
    chain.push(item);
  };

  if (!hasSemanticText(target)) {
    const ACTION_CHILD_RE =
      /去完成|去看看|去逛逛|逛一逛|去浏览|做任务|立即前往|去参与|去领取|去使用|去购买/;
    const isActionChild = (c: UiNode) => {
      const t = (c.text || c.desc).trim();
      return t.length > 0 && t.length <= 12 && ACTION_CHILD_RE.test(t);
    };
    const children = getDescendants(nodes, target, 4)
      .filter(
        (c) => (hasSemanticText(c) || c.clickable) && !nearlySameBounds(c.bounds, target.bounds),
      )
      .sort((a, b) => {
        const txtDiff = Number(hasSemanticText(b)) - Number(hasSemanticText(a));
        if (txtDiff !== 0) return txtDiff;
        const clickDiff = Number(b.clickable) - Number(a.clickable);
        if (clickDiff !== 0) return clickDiff;
        return area(a.bounds) - area(b.bounds);
      });
    const nonActionTitle = children.find((c) => hasSemanticText(c) && !isActionChild(c));
    const actionBtn = children.find((c) => isActionChild(c));
    if (nonActionTitle) pushUnique(nonActionTitle);
    if (actionBtn) pushUnique(actionBtn);
    for (const child of children) {
      if (chain.length >= 2) break;
      pushUnique(child);
    }
  }

  pushUnique(target);

  let ancestorAdded = 0;
  for (const anc of getAncestors(nodes, target)) {
    if (ancestorAdded >= 3 || chain.length >= 5) break;
    if (isBlankHugeShell(anc, screenArea)) continue;
    const duplicateOfPicked = chain.some(
      (picked) =>
        nearlySameBounds(picked.bounds, anc.bounds) &&
        !(hasSemanticText(anc) && anc.text !== picked.text && anc.desc !== picked.desc),
    );
    if (duplicateOfPicked && !anc.clickable) continue;
    if (duplicateOfPicked && hasSemanticText(target)) continue;
    pushUnique(anc);
    ancestorAdded++;
  }

  return chain.slice(0, 5);
}

/**
 * Finds the semantic hit chain at point (x, y), prioritizing foreground elements,
 * filtering out giant blank overlay shells, and returning only same-lineage nodes
 * so unrelated occluded background branches never pollute the candidate bar.
 */
export function findSemanticHitChain(
  nodes: UiNode[],
  x: number,
  y: number,
  screen?: { width: number; height: number },
): UiNode[] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
  const screenArea = resolveScreenArea(nodes, screen);
  const rawHits = nodes.filter((n) => {
    const b = n.bounds;
    if (!n.visible || area(b) <= 0) return false;
    if (x < b.left || x >= b.right || y < b.top || y >= b.bottom) return false;
    return !isBlankHugeShell(n, screenArea);
  });

  if (rawHits.length === 0) {
    return findNodesAtPoint(nodes, x, y).slice(0, 4);
  }

  // Exact bounds dedup: keep stronger semantic / clickable / deeper node per box.
  const byBox = new Map<string, UiNode>();
  const rankNode = (n: UiNode) =>
    (hasSemanticText(n) ? 1000 : 0) + (n.clickable ? 200 : 0) + n.depth;
  for (const n of rawHits) {
    const k = `${n.bounds.left},${n.bounds.top},${n.bounds.right},${n.bounds.bottom}`;
    const prev = byBox.get(k);
    if (!prev || rankNode(n) > rankNode(prev)) {
      byBox.set(k, n);
    }
  }
  const deduped = Array.from(byBox.values());

  // Compute max depth reached along each hit node's in-hit descendant branch.
  const branchDepthMap = new Map<number, number>();
  for (const n of deduped) branchDepthMap.set(n.index, n.depth);
  for (const n of deduped) {
    let p = n.parentIndex;
    const seen = new Set<number>();
    while (p >= 0 && p < nodes.length && !seen.has(p)) {
      seen.add(p);
      const cur = branchDepthMap.get(p);
      if (cur !== undefined && n.depth > cur) {
        branchDepthMap.set(p, n.depth);
      }
      p = nodes[p].parentIndex;
    }
  }

  const maxBranchDepth = Math.max(...Array.from(branchDepthMap.values()));
  const ranked = [...deduped].sort((a, b) => {
    const aNearFg = maxBranchDepth - (branchDepthMap.get(a.index) ?? a.depth) <= 1;
    const bNearFg = maxBranchDepth - (branchDepthMap.get(b.index) ?? b.depth) <= 1;
    if (aNearFg !== bNearFg) return aNearFg ? -1 : 1;

    const aLabeledSmall = hasSemanticText(a) && area(a.bounds) < screenArea * 0.35;
    const bLabeledSmall = hasSemanticText(b) && area(b.bounds) < screenArea * 0.35;
    if (aLabeledSmall !== bLabeledSmall) return aLabeledSmall ? -1 : 1;

    const locA = isLocatableNode(a);
    const locB = isLocatableNode(b);
    if (locA !== locB) return locA ? -1 : 1;

    const areaDiff = area(a.bounds) - area(b.bounds);
    if (areaDiff !== 0) return areaDiff;
    return b.depth - a.depth;
  });

  const primary = ranked[0];
  return primary ? buildNodeLineage(nodes, primary, screen) : [];
}

export function parseScreenshotResult(result: unknown): UiScreenshot | undefined {
  const parts: unknown[] = isRecord(result) && Array.isArray(result.content) ? result.content : [];
  const sc = isRecord(result) && isRecord(result.structuredContent) ? result.structuredContent : {};
  for (const p of parts) {
    if (isRecord(p) && p.type === "image" && typeof p.data === "string") {
      const mime = typeof p.mimeType === "string" ? p.mimeType : "image/png";
      const uri = p.data.startsWith("data:") ? p.data : `data:${mime};base64,${p.data}`;
      return { uri, width: int(sc.width), height: int(sc.height) };
    }
  }
  const data = str(sc.data) || str(sc.base64) || str(sc.image);
  if (data) {
    const uri = data.startsWith("data:")
      ? data
      : `data:${str(sc.mimeType) || "image/png"};base64,${data}`;
    return { uri, width: int(sc.width), height: int(sc.height) };
  }
  return undefined;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

// ---------- I/O ----------

function withTimeout<T>(p: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(new UiTreeError("已取消读取。", "TIMEOUT"));
    const timer = setTimeout(() => reject(new UiTreeError("读取控件树超时。", "TIMEOUT")), ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new UiTreeError("已取消读取。", "TIMEOUT"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

function toUiError(e: unknown): UiTreeError {
  if (e instanceof UiTreeError) return e;
  if (e instanceof McpClientError) {
    if (e.errorCode === "PAIRING_REQUIRED" || e.errorCode === "PAIRING_DENIED") {
      return new UiTreeError(e.message, "PAIRING_REQUIRED");
    }
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (/PAIRING_REQUIRED|等待.*配对|配对请求/i.test(msg))
    return new UiTreeError(msg, "PAIRING_REQUIRED");
  if (/TOOL_DISABLED|工具权限中开启|未启用/i.test(msg))
    return new UiTreeError(msg, "TOOL_DISABLED");
  if (/冷却期|SCREEN_CONSENT_COOLDOWN/i.test(msg))
    return new UiTreeError(msg, "CONSENT_COOLDOWN");
  if (/超时|timeout/i.test(msg)) return new UiTreeError(msg, "TIMEOUT");
  if (/rate|429|限流|too many/i.test(msg) || (e instanceof McpClientError && e.status === 429))
    return new UiTreeError(msg, "RATE_LIMIT");
  if (/accessib|无障碍|A11Y_SERVICE_NOT_RUNNING/i.test(msg))
    return new UiTreeError(msg, "ACCESSIBILITY_OFF");
  return new UiTreeError(msg, "UNKNOWN");
}

function mapClassifiedToUiTreeError(toolName: string, result: unknown): UiTreeError | undefined {
  const classified = classifyToolFailure(toolName, result);
  if (!classified) return undefined;
  switch (classified.code) {
    case "A11Y_SERVICE_NOT_RUNNING":
      return new UiTreeError(classified.message, "ACCESSIBILITY_OFF");
    case "PAIRING_REQUIRED":
    case "PAIRING_DENIED":
      return new UiTreeError(classified.message, "PAIRING_REQUIRED");
    case "TOOL_DISABLED":
      return new UiTreeError(classified.message, "TOOL_DISABLED");
    case "RATE_LIMITED":
      return new UiTreeError(classified.message, "RATE_LIMIT");
    case "SCREEN_CONSENT_COOLDOWN":
      return new UiTreeError(classified.message, "CONSENT_COOLDOWN");
    case "TIMEOUT":
      return new UiTreeError(classified.message, "TIMEOUT");
    default:
      return new UiTreeError(classified.message, "UNKNOWN");
  }
}

async function call(
  session: McpSession,
  tool: McpTool,
  args: Record<string, unknown>,
  opts: ReadUiTreeOptions,
) {
  const result = await withTimeout(
    session.client.callTool(tool, args, session.mode, session.protocolVersion),
    opts.timeoutMs ?? 20_000,
    opts.signal,
  );
  const err = mapClassifiedToUiTreeError(tool.name, result);
  if (err) throw err;
  return result;
}

async function runScript(
  session: McpSession,
  code: string,
  opts: ReadUiTreeOptions,
): Promise<unknown> {
  const tool = findRunnableScriptTool(session.tools);
  if (!tool) throw new UiTreeError("设备未提供脚本执行工具。", "NO_TOOL");
  const args = buildScriptRunArguments(tool, code, "studio-ui-tree.js");
  return call(session, tool, args, opts);
}

export async function captureScreen(
  session: McpSession,
  opts: ReadUiTreeOptions = {},
): Promise<UiScreenshot | undefined> {
  const tool = findTool(session.tools, CAPTURE_RE);
  if (!tool) return undefined;
  try {
    return parseScreenshotResult(
      await call(session, tool, {}, { ...opts, timeoutMs: opts.timeoutMs ?? 15_000 }),
    );
  } catch (e) {
    const err = toUiError(e);
    if (err.code === "TIMEOUT" && opts.signal?.aborted) throw err;
    return undefined;
  }
}

export async function readUiTree(
  session: McpSession,
  opts: ReadUiTreeOptions = {},
): Promise<UiSnapshot> {
  // AutoJs6 Bridge 的 ui_dump 明确限制 maxNodes <= 400，超出会直接 INVALID_ARGUMENTS。
  const maxNodes = clamp(opts.maxNodes ?? 400, 1, 400);
  // 电商首页动辄上千个节点，400 必被截断（tab 栏这种靠后的节点直接消失）。
  // 截断时改走自带脚本再抓一次，深度优先也能覆盖到更多分支。
  const scriptMaxNodes = clamp(opts.scriptMaxNodes ?? 1200, 1, 2000);
  const maxDepth = clamp(opts.maxDepth ?? 32, 1, 32);
  const visibleOnly = opts.visibleOnly !== false;
  const caps = canReadUiTree(session.tools);
  if (!caps.dump && !caps.script)
    throw new UiTreeError("设备未提供 ui_dump 或脚本执行工具，无法读取控件树。", "NO_TOOL");

  const screenshotPromise: Promise<UiScreenshot | undefined> =
    opts.withScreenshot === false ? Promise.resolve(undefined) : captureScreen(session, opts);
  screenshotPromise.catch(() => undefined);

  const errors: UiTreeError[] = [];
  let parsed: ParsedUiTree | undefined;
  let source: UiTreeSource = "ui_dump";

  const dumpTool = findTool(session.tools, DUMP_RE);
  if (dumpTool) {
    try {
      parsed = parseUiDumpResult(
        await call(session, dumpTool, { format: "json", maxNodes, maxDepth, visibleOnly }, opts),
        maxNodes,
      );
    } catch (e) {
      errors.push(toUiError(e));
    }
  }
  if (!parsed && caps.script && !opts.signal?.aborted) {
    try {
      parsed = parseUiDumpResult(
        await runScript(session, buildUiTreeScript({ maxNodes, maxDepth, visibleOnly }), opts),
        maxNodes,
      );
      source = "script";
    } catch (e) {
      errors.push(toUiError(e));
    }
  }
  // ui_dump 被 400 上限截断时，用自带脚本补抓更完整的树（更深的节点才画得出框）。
  if (parsed?.truncated && caps.script && !opts.signal?.aborted) {
    try {
      const deeper = parseUiDumpResult(
        await runScript(
          session,
          buildUiTreeScript({ maxNodes: scriptMaxNodes, maxDepth, visibleOnly }),
          opts,
        ),
        scriptMaxNodes,
      );
      if (deeper.nodes.length > parsed.nodes.length) {
        parsed = deeper;
        source = "script";
      }
    } catch (e) {
      errors.push(toUiError(e));
    }
  }
  if (!parsed && opts.allowUiautomator && caps.script && !opts.signal?.aborted) {
    try {
      parsed = parseUiDumpResult(
        await runScript(session, buildUiautomatorScript(), opts),
        maxNodes,
      );
      source = "uiautomator";
    } catch (e) {
      errors.push(toUiError(e));
    }
  }
  if (!parsed) {
    const first = errors.find((e) => e.code === "ACCESSIBILITY_OFF") ?? errors[errors.length - 1];
    throw new UiTreeError(
      errors.map((e) => e.message).join("；") || "读取控件树失败。",
      first?.code ?? "UNKNOWN",
    );
  }
  if (!parsed.nodes.length)
    throw new UiTreeError("控件树为空：请确认无障碍服务已开启且界面已渲染。", "ACCESSIBILITY_OFF");

  const screenshot = await screenshotPromise;
  const screen = { ...parsed.screen };
  if (screenshot) {
    if (!screen.width && screenshot.width) screen.width = screenshot.width;
    if (!screen.height && screenshot.height) screen.height = screenshot.height;
    if (!screenshot.width) screenshot.width = screen.width;
    if (!screenshot.height) screenshot.height = screen.height;
  }
  return { ...parsed, screen, screenshot, source, capturedAt: Date.now() };
}

/** Device-side uniqueness check via ui_find; null when the tool is unavailable or fails. */
export async function countSelectorMatches(
  session: McpSession,
  selector: Record<string, string | number>,
  opts: ReadUiTreeOptions = {},
): Promise<number | null> {
  const tool = findTool(session.tools, FIND_RE);
  if (!tool) return null;
  try {
    const result = await call(
      session,
      tool,
      { selector, limit: 20 },
      { ...opts, timeoutMs: opts.timeoutMs ?? 8_000 },
    );
    const payload = unwrapPayload(result);
    if (isRecord(payload)) {
      if (typeof payload.count === "number") return payload.count;
      if (Array.isArray(payload.nodes)) return payload.nodes.length;
    }
    return null;
  } catch {
    return null;
  }
}
