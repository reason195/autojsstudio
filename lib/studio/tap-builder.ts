import type { Block, BlockType } from "../autojs/models";
import { isVolatileText, proposeSelectors, shortClass, shortId } from "../autojs/selector-codegen";
import { getDescendants, type UiNode, type UiSnapshot } from "../mcp/ui-tree";
import { describeBlock } from "./block-editor";

export type TapPickMode = "box" | "ocr" | "ratio";

export type TapActionKind =
  | "click"
  | "ocrClick"
  | "browse"
  | "waitSec"
  | "waitCountdown"
  | "safeBack"
  | "crossReturn"
  | "anchor"
  | "inputText"
  | "launchApp"
  | "waitForElement"
  | "swipeDir";

export type OnMissingPolicy = "skip" | "retry" | "pause";

export type GestureDirection = "right" | "left";

export type SwipeDirection = "up" | "down" | "left" | "right";

export type SwipeSpan = "step" | "half";

export type BrowsePreset = "generic" | "ecommerce" | "jd";

export type StudioGuards = {
  autoDismissPopups: boolean;
  pauseOnCaptcha: boolean;
  ratioCoords: boolean;
};

export const DEFAULT_STUDIO_GUARDS: StudioGuards = {
  autoDismissPopups: true,
  pauseOnCaptcha: true,
  ratioCoords: true,
};

export const DEFAULT_BROWSE_STOP_KEYWORDS = [
  "已完成",
  "任务完成",
  "浏览完成",
  "已领取",
  "去领取",
] as const;

export const ECOMMERCE_BROWSE_STOP_KEYWORDS = [
  "+1京豆",
  "京豆+",
  "已获得京豆",
  ...DEFAULT_BROWSE_STOP_KEYWORDS,
] as const;

export type BuildTapBlockOptions = {
  action: TapActionKind;
  node?: UiNode | null;
  snapshot?: UiSnapshot | null;
  /** Ratio coordinate [0..1, 0..1] used in ratio/ocr fallback mode. */
  ratioPoint?: [number, number];
  /** Stay/wait duration in seconds. */
  waitSec?: number;
  /** Input text when action === "inputText". */
  inputText?: string;
  /** Behavior when target is not found at runtime. */
  onMissing?: OnMissingPolicy;
  /** Bottom navigation bar horizontal swipe direction for cross-app return. */
  gestureDir?: GestureDirection;
  /** Screen swipe direction when action === "swipeDir". */
  swipeDir?: SwipeDirection;
  /** Swipe stride span: "step" (~24% height) or "half" (~44% height). */
  swipeSpan?: SwipeSpan;
  /** Whether to gently scroll while waiting for countdown. */
  scrollWhileWait?: boolean;
  /** Host app package name for cross-app detection/return. */
  hostPackage?: string;
  /** Explicit package name when action === "launchApp". */
  packageName?: string;
  /** Explicit app name when action === "launchApp". */
  appName?: string;
  /** Anchor expression to stop safeBack / verify return. */
  anchorExpr?: string;
  /** Optional keywords that stop browse early when detected on screen. */
  stopKeywords?: string[];
  /** Optional browse preset ("generic" by default; "ecommerce"/"jd" adds e-commerce tokens). */
  browsePreset?: BrowsePreset;
  /** Optional explicit timeout in ms (used by waitForElement). */
  timeoutMs?: number;
};

export type BuildHttpRequestBlockOptions = {
  /** Pre-rendered AutoJs6 snippet (e.g. from proxypin.generateAutoJsHttpSnippet). */
  snippet?: string;
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  contentType?: string;
  body?: unknown;
  label?: string;
};

const ECOMMERCE_PKG_RE = /(?:jingdong|taobao|tmall|pinduoduo|xunmeng)/i;
const SENSITIVE_HTTP_HEADER_RE =
  /(?:^authorization$|^proxy-authorization$|^cookie$|^set-cookie$|token|api[-_]?key|secret|session|passwd|password)/i;
const SENSITIVE_HTTP_PARAM_RE =
  /(?:token|api[-_]?key|secret|passwd|password|session[-_]?id|^session$|^auth(?:orization)?$|^cookie$|^sign(?:ature)?$|^sig$|^pwd$|^utsk$|[_-]auth$|[_-]sign(?:ature)?$)/i;
const SKIPPED_HTTP_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "accept-encoding",
  "transfer-encoding",
]);
const REDACTED_PLACEHOLDER = "<请替换为有效凭证>";
const REDACTED_HEADER_PLACEHOLDER = "REDACTED_CREDENTIAL";

function redactUrlParams(rawUrl: string): string {
  if (!rawUrl || !rawUrl.includes("?")) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    let changed = false;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_HTTP_PARAM_RE.test(key)) {
        parsed.searchParams.set(key, "REDACTED");
        changed = true;
      }
    }
    return changed ? parsed.toString() : rawUrl;
  } catch {
    return rawUrl;
  }
}

function redactJsonValue(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => redactJsonValue(item, depth + 1));
  if (typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_HTTP_PARAM_RE.test(k) && v !== undefined && v !== null && v !== "") {
      out[k] = REDACTED_PLACEHOLDER;
    } else {
      out[k] = redactJsonValue(v, depth + 1);
    }
  }
  return out;
}

export function formatNodeLabel(node: UiNode): string {
  const raw =
    node.text || node.desc || (node.id ? `#${shortId(node.id)}` : shortClass(node.className));
  return raw.replace(/\s+/g, " ").trim().slice(0, 28) || "控件";
}

const OPAQUE_CARD_ID_RE = /(?:^skuId[_-]?\d+|[0-9a-f]{8,}|\d{5,})/i;
const PUNCT_ONLY_RE = /^[\s¥$￥+\-\d,.\/():：%]+$/;
const NOISE_ASSET_TEXT_RE = /(?:\.(?:png|jpe?g|webp|gif|svg|bmp)$|^[0-9a-f_-]{8,}$)/i;
const HAS_CJK_RE = /[\u4e00-\u9fa5]/;

/** Finds the most informative visible descendant text/desc node inside a container card. */
export function findRepresentativeChildText(node: UiNode, allNodes: UiNode[]): UiNode | null {
  if (!allNodes.length) return null;
  const descendants = getDescendants(allNodes, node, 3);
  const candidates: { child: UiNode; score: number }[] = [];
  for (const child of descendants) {
    const raw = (child.text || child.desc).replace(/\s+/g, " ").trim();
    if (raw.length < 2 || PUNCT_ONLY_RE.test(raw) || NOISE_ASSET_TEXT_RE.test(raw)) continue;
    let score = raw.length >= 3 && raw.length <= 24 ? 30 : 15;
    if (HAS_CJK_RE.test(raw)) score += 15;
    if (!isVolatileText(raw)) score += 20;
    if (child.text.trim()) score += 10;
    if (child.clickable) score += 5;
    score -= Math.max(0, child.depth - node.depth);
    candidates.push({ child, score });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].child;
}

/**
 * Formats a concise human-readable Chinese label for a UI node:
 * uses its own text/desc, borrows representative child label for unlabeled cards,
 * skips opaque dynamic hashes like `#skuId_...`, and falls back to semantic role names.
 */
export function formatNodeSemanticLabel(node: UiNode, allNodes: UiNode[] = []): string {
  const own = (node.text || node.desc).replace(/\s+/g, " ").trim();
  if (own) return own.slice(0, 16);

  const child = findRepresentativeChildText(node, allNodes);
  if (child) {
    const childTxt = (child.text || child.desc).replace(/\s+/g, " ").trim().slice(0, 12);
    if (childTxt) return `含「${childTxt}」`;
  }

  const sid = node.id ? shortId(node.id.trim()) : "";
  if (sid && !OPAQUE_CARD_ID_RE.test(sid)) {
    return `#${sid.slice(0, 16)}`;
  }

  if (node.editable) return "输入框";
  if (node.clickable) return "可点卡片";
  return "布局容器";
}

/** Concise Chinese role badge replacing raw Android class names in lineage chips. */
export function describeNodeRoleTag(node: UiNode, selected?: UiNode | null): string {
  if (selected && node.index === selected.index) return "当前";
  if (node.editable) return "输入框";
  if (node.clickable) {
    return !node.text.trim() && !node.desc.trim() ? "可点卡片" : "按钮";
  }
  if (node.text.trim() || node.desc.trim()) return "文字";
  return "父容器";
}

/** Strips dynamic counters like `(2/20)` or `1/4` to yield a stable row anchor prefix. */
export function stripDynamicProgress(text: string): string {
  return text
    .replace(/[(（]\s*\d+\s*\/\s*\d+\s*[）)]/g, "")
    .replace(/\b\d+\s*\/\s*\d+\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getRowCardAncestor(node: UiNode, allNodes: UiNode[]): UiNode | null {
  let p = node.parentIndex;
  const seen = new Set<number>([node.index]);
  let best: UiNode | null = null;
  for (let i = 0; i < 6 && p >= 0 && p < allNodes.length; i++) {
    if (seen.has(p)) break;
    seen.add(p);
    const anc = allNodes[p];
    const w = anc.bounds.right - anc.bounds.left;
    const h = anc.bounds.bottom - anc.bounds.top;
    if (w >= 300 && h >= 60 && h <= 560) {
      best = anc;
      if (anc.clickable) return anc;
    } else if (h > 650) {
      break;
    }
    p = anc.parentIndex;
  }
  return best;
}

/** Finds a task action button inside an unlabeled row container card (e.g. `去看看`). */
export function findRowActionButton(node: UiNode, allNodes: UiNode[]): UiNode | null {
  if (!allNodes.length) return null;
  if (node.text.trim() || node.desc.trim()) return null;
  const w = node.bounds.right - node.bounds.left;
  const h = node.bounds.bottom - node.bounds.top;
  if (w < 260 || h <= 0 || h > 620) return null;

  const hits = getDescendants(allNodes, node, 4).filter((c) => {
    const raw = (c.text || c.desc).replace(/\s+/g, " ").trim();
    return raw.length > 0 && raw.length <= 12 && ROW_ACTION_BTN_RE.test(raw);
  });
  if (!hits.length) return null;

  hits.sort((a, b) => {
    const clickDiff = Number(b.clickable) - Number(a.clickable);
    if (clickDiff !== 0) return clickDiff;
    const rightDiff = b.bounds.right - a.bounds.right;
    if (rightDiff !== 0) return rightDiff;
    return (
      (a.bounds.right - a.bounds.left) * (a.bounds.bottom - a.bounds.top) -
      (b.bounds.right - b.bounds.left) * (b.bounds.bottom - b.bounds.top)
    );
  });
  return hits[0];
}

/** Finds a stable horizontal-row text anchor (like `浏览惊喜好物`) to disambiguate duplicate buttons. */
export function findRowAnchorText(node: UiNode, allNodes: UiNode[]): string {
  if (!allNodes.length) return "";
  const nodeCy = (node.bounds.top + node.bounds.bottom) / 2;
  const nodeCx = (node.bounds.left + node.bounds.right) / 2;
  const card = getRowCardAncestor(node, allNodes);
  const pool = card
    ? getDescendants(allNodes, card, 4)
    : allNodes.filter((n) => {
        if (!n.visible) return false;
        const bh = n.bounds.bottom - n.bounds.top;
        const bw = n.bounds.right - n.bounds.left;
        if (bw <= 0 || bh <= 0 || bh > 220) return false;
        const cy = (n.bounds.top + n.bounds.bottom) / 2;
        return Math.abs(cy - nodeCy) <= 120;
      });

  const cands: { text: string; score: number }[] = [];
  for (const c of pool) {
    if (c.index === node.index) continue;
    const raw = (c.text || c.desc).replace(/\s+/g, " ").trim();
    if (!raw || raw.length < 2 || PUNCT_ONLY_RE.test(raw) || NOISE_ASSET_TEXT_RE.test(raw)) {
      continue;
    }
    if (ROW_ACTION_BTN_RE.test(raw) && raw.length <= 10) continue;
    const stripped = stripDynamicProgress(raw);
    if (stripped.length < 2 || PUNCT_ONLY_RE.test(stripped) || NOISE_ASSET_TEXT_RE.test(stripped)) {
      continue;
    }
    const cx = (c.bounds.left + c.bounds.right) / 2;
    let score = stripped.length >= 3 && stripped.length <= 20 ? 30 : 12;
    if (HAS_CJK_RE.test(stripped)) score += 15;
    if (c.text.trim()) score += 12;
    if (!isVolatileText(stripped)) score += 20;
    if (cx <= nodeCx) score += 10;
    score -= Math.round(Math.abs((c.bounds.top + c.bounds.bottom) / 2 - nodeCy) / 20);
    cands.push({ text: stripped.slice(0, 16), score });
  }
  if (!cands.length) return "";
  cands.sort((a, b) => b.score - a.score);
  return cands[0].text;
}

/** Resolves unlabeled row cards to their actionable button and sibling anchor when available. */
export function resolveEffectiveClickTarget(
  node: UiNode,
  allNodes: UiNode[],
): { target: UiNode; anchorText: string; redirectedFromParent: boolean } {
  const actionBtn = findRowActionButton(node, allNodes);
  if (actionBtn) {
    const rep = findRepresentativeChildText(node, allNodes);
    const repAnchor = rep ? stripDynamicProgress((rep.text || rep.desc).trim()) : "";
    const anchor = findRowAnchorText(actionBtn, allNodes) || repAnchor;
    return { target: actionBtn, anchorText: anchor, redirectedFromParent: true };
  }
  return {
    target: node,
    anchorText: findRowAnchorText(node, allNodes),
    redirectedFromParent: false,
  };
}

export const TASK_ENTRY_TEXT_RE = /去完成|去看看|去逛逛|逛一逛|去浏览|做任务|立即前往|去参与/;

const ROW_ACTION_BTN_RE =
  /去完成|去看看|去逛逛|逛一逛|去浏览|做任务|立即前往|去参与|去领取|去使用|去购买/;

const LANDING_COUNTDOWN_RE =
  /(?:还剩|倒计时|浏览\s*(\d+)\s*秒|(\d+)\s*秒(?:后|领|完|得)|已完成|点击立即返回)/;

/** Returns true when a UI node looks like a task entry button that opens a landing page. */
export function isTaskEntryNode(node: UiNode | null | undefined): boolean {
  if (!node) return false;
  return TASK_ENTRY_TEXT_RE.test(`${node.text} ${node.desc}`);
}

export type LandingContextMatch = {
  detected: boolean;
  reason: string;
  suggestedSec: number;
};

/** Computes a compact text signature of the first few visible nodes for page-jump detection. */
export function snapshotTextSignature(snapshot: UiSnapshot | null | undefined): string {
  if (!snapshot) return "";
  const parts: string[] = [];
  for (let i = 0; i < snapshot.nodes.length && parts.length < 5; i++) {
    const label = (snapshot.nodes[i].text || snapshot.nodes[i].desc || "").trim();
    if (label && label.length >= 2) parts.push(label.slice(0, 16));
  }
  return parts.join("|");
}

/** Inspects a UI snapshot and optional recent task-button click to detect whether a landing page is active. */
export function detectLandingContext(
  snapshot: UiSnapshot | null | undefined,
  pendingTaskClick?: {
    isTaskEntry: boolean;
    prevActivity: string;
    prevPkg: string;
    prevSignature?: string;
    clickedAt: number;
  } | null,
): LandingContextMatch {
  if (!snapshot) return { detected: false, reason: "", suggestedSec: 15 };
  let countdownSec = 0;
  let hasCountdownToken = false;
  const maxNodes = Math.min(snapshot.nodes.length, 400);
  for (let i = 0; i < maxNodes; i++) {
    const n = snapshot.nodes[i];
    const combined = `${n.text} ${n.desc}`.trim();
    if (!combined) continue;
    const m = LANDING_COUNTDOWN_RE.exec(combined);
    if (m) {
      hasCountdownToken = true;
      const parsed = Number(m[1] || m[2] || 0);
      if (parsed > 0 && parsed <= 60) {
        countdownSec = Math.max(countdownSec, parsed);
      }
      if (countdownSec > 0) break;
    }
  }

  const curPkg = snapshot.window?.packageName?.trim() ?? "";
  const curAct = snapshot.window?.activity?.trim() ?? "";
  const curSig = snapshotTextSignature(snapshot);
  const signatureChanged = Boolean(
    pendingTaskClick?.prevSignature && curSig && curSig !== pendingTaskClick.prevSignature,
  );
  const recentTaskJump = Boolean(
    pendingTaskClick &&
    pendingTaskClick.isTaskEntry &&
    Date.now() - pendingTaskClick.clickedAt < 18_000 &&
    ((curAct && pendingTaskClick.prevActivity && curAct !== pendingTaskClick.prevActivity) ||
      (curPkg && pendingTaskClick.prevPkg && curPkg !== pendingTaskClick.prevPkg) ||
      signatureChanged ||
      hasCountdownToken),
  );

  if (hasCountdownToken) {
    return {
      detected: true,
      reason: countdownSec > 0 ? `识别到约 ${countdownSec}s 浏览倒计时` : "识别到倒计时 / 完成提示",
      suggestedSec: countdownSec > 0 ? Math.min(30, countdownSec + 2) : 15,
    };
  }
  if (recentTaskJump) {
    return {
      detected: true,
      reason: "已跳转到任务落地页",
      suggestedSec: 15,
    };
  }
  return { detected: false, reason: "", suggestedSec: 15 };
}

export function computeNodeRatio(
  node: UiNode,
  screen?: { width: number; height: number },
): [number, number] {
  const sw = screen && screen.width > 0 ? screen.width : 1080;
  const sh = screen && screen.height > 0 ? screen.height : 2400;
  const b = node.bounds;
  const cx = b.right > b.left ? (b.left + b.right) / 2 : node.center[0];
  const cy = b.bottom > b.top ? (b.top + b.bottom) / 2 : node.center[1];
  const rx = Math.max(0.01, Math.min(0.99, Math.round((cx / sw) * 1000) / 1000));
  const ry = Math.max(0.01, Math.min(0.99, Math.round((cy / sh) * 1000) / 1000));
  return [rx, ry];
}

export function buildSelectorExprForNode(node: UiNode, allNodes: UiNode[]): string {
  const candidates = proposeSelectors(node, allNodes);
  const semantic = candidates.find((c) => c.strategy !== "bounds" && c.strategy !== "structure");
  if (semantic && semantic.expr) return semantic.expr;

  if (!node.text.trim() && !node.desc.trim()) {
    const child = findRepresentativeChildText(node, allNodes);
    if (child) {
      const childCandidates = proposeSelectors(child, allNodes);
      const childSemantic = childCandidates.find(
        (c) => c.strategy !== "bounds" && c.strategy !== "structure",
      );
      if (childSemantic && childSemantic.expr) return childSemantic.expr;
      if (child.text.trim()) return `text(${JSON.stringify(child.text.trim())})`;
      if (child.desc.trim()) return `desc(${JSON.stringify(child.desc.trim())})`;
    }
  }

  const first = candidates.find((c) => c.strategy !== "bounds");
  if (first && first.expr) return first.expr;
  if (node.text.trim()) return `text(${JSON.stringify(node.text.trim())})`;
  if (node.desc.trim()) return `desc(${JSON.stringify(node.desc.trim())})`;
  if (node.id.trim()) return `id(${JSON.stringify(shortId(node.id.trim()))})`;
  return "";
}

function resolveBrowseKeywords(options: BuildTapBlockOptions, resolvedHostPkg: string): string[] {
  const custom = (options.stopKeywords ?? []).map((item) => item.trim()).filter(Boolean);
  if (custom.length > 0) return custom;
  if (
    options.browsePreset === "jd" ||
    options.browsePreset === "ecommerce" ||
    ECOMMERCE_PKG_RE.test(resolvedHostPkg)
  ) {
    return [...ECOMMERCE_BROWSE_STOP_KEYWORDS];
  }
  return [...DEFAULT_BROWSE_STOP_KEYWORDS];
}

/**
 * Builds a standard Project Block (fully compatible with existing codegen/storage)
 * from a zero-code tap action on a device layout box or screen point.
 */
export function buildTapBlock(options: BuildTapBlockOptions): {
  type: BlockType;
  params: Block["params"];
} {
  const {
    action,
    node = null,
    snapshot = null,
    waitSec = 2,
    inputText = "",
    onMissing = "skip",
    gestureDir = "right",
    swipeDir = "up",
    swipeSpan = "step",
    scrollWhileWait = true,
    anchorExpr = "",
  } = options;

  const resolvedHostPkg = (options.hostPackage ?? snapshot?.window?.packageName ?? "").trim();
  const allNodes = snapshot?.nodes ?? [];
  const label = node ? formatNodeSemanticLabel(node, allNodes) : "屏幕区域";
  const ratioPoint =
    options.ratioPoint ?? (node ? computeNodeRatio(node, snapshot?.screen) : [0.5, 0.5]);
  const [rxVal, ryVal] = ratioPoint;
  const waitMs = Math.max(0, Math.round(waitSec * 1000));

  if (action === "inputText") {
    const valueText = inputText.trim() || "示例文字";
    const timeout = onMissing === "retry" ? 6000 : 3000;
    if (!node) {
      return {
        type: "inputText",
        params: {
          text: valueText,
          value: valueText,
          timeout,
          onMissing,
        },
      };
    }
    const textKey = node.text.trim();
    const idKey = node.id.trim() ? shortId(node.id.trim()) : "";
    const descKey = node.desc.trim();
    return {
      type: "inputText",
      params: {
        ...(idKey ? { id: idKey } : {}),
        ...(!idKey && descKey ? { desc: descKey } : {}),
        ...(!idKey && !descKey && textKey ? { targetText: textKey } : {}),
        text: valueText,
        value: valueText,
        timeout,
        onMissing,
      },
    };
  }

  if (action === "launchApp") {
    const pkg = (options.packageName ?? resolvedHostPkg).trim();
    const appName = (options.appName ?? "").trim();
    return {
      type: "launchApp",
      params: {
        ...(pkg ? { packageName: pkg } : {}),
        ...(appName ? { appName } : {}),
        ...(!pkg && !appName ? { appName: "设置" } : {}),
        ...(waitMs > 0 ? { waitMs } : {}),
      },
    };
  }

  if (action === "waitForElement") {
    const idKey = node?.id.trim() ? shortId(node.id.trim()) : "";
    const descKey = node?.desc.trim() ?? "";
    const textKey = node?.text.trim() ?? "";
    const fallbackText = !idKey && !descKey && !textKey ? anchorExpr.trim() || "签到" : "";
    const timeout =
      options.timeoutMs !== undefined
        ? Math.max(0, Math.round(options.timeoutMs))
        : waitSec > 0
          ? Math.max(2000, waitMs)
          : 5000;
    return {
      type: "waitForElement",
      params: {
        ...(idKey ? { id: idKey } : {}),
        ...(!idKey && descKey ? { desc: descKey } : {}),
        ...(!idKey && !descKey && (textKey || fallbackText)
          ? { text: textKey || fallbackText }
          : {}),
        timeout,
        onMissing,
      },
    };
  }

  if (action === "swipeDir") {
    const dirLabels: Record<SwipeDirection, string> = {
      up: "向上",
      down: "向下",
      left: "向左",
      right: "向右",
    };
    const spanLabel = swipeSpan === "half" ? "半屏滑动" : "轻滑（1/4屏）";
    const dur = swipeSpan === "half" ? 500 : 420;
    const lines = [
      `// [TAP:swipeDir] ${dirLabels[swipeDir]}${spanLabel}`,
      `__swipeDir(${JSON.stringify(swipeDir)}, ${dur}, ${JSON.stringify(swipeSpan)});`,
      ...(waitMs > 0 ? [`sleep(${waitMs});`] : []),
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "waitSec") {
    const sec = Math.max(1, Math.round(waitSec || 5));
    const lines = [`// [TAP:waitSec] 等待 ${sec} 秒`, `sleep(${sec * 1000});`];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "waitCountdown") {
    const maxSec = Math.max(3, Math.round(waitSec || 15));
    const lines = [
      `// [TAP:waitCountdown] 等待倒计时结束（最多 ${maxSec} 秒${scrollWhileWait ? " · 边看边轻滑" : ""}）`,
      `__waitCountdown(${maxSec}, ${scrollWhileWait ? "true" : "false"});`,
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "ocrClick") {
    const keyword = (node?.text || node?.desc || "").trim().slice(0, 12);
    const lines = [
      `// [TAP:ocrClick] 找字点击「${label}」(${Math.round(rxVal * 100)}%, ${Math.round(ryVal * 100)}%)`,
      `__smartTapImage(${JSON.stringify(keyword)}, ${rxVal}, ${ryVal});`,
      ...(waitMs > 0 ? [`sleep(${waitMs});`] : []),
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "browse") {
    const browseSec = Math.max(3, Math.round(waitSec || 15));
    const keywords = resolveBrowseKeywords(options, resolvedHostPkg);
    const lines = [
      `// [TAP:browse] 安全区慢滑 ${browseSec} 秒（出现完成关键词提前结束）`,
      `(function () {`,
      `  var __stopWords = ${JSON.stringify(keywords)};`,
      `  var endAt = Date.now() + ${browseSec * 1000};`,
      `  while (Date.now() < endAt) {`,
      `    __guardCheck();`,
      `    if (__hasAnyText(__stopWords)) break;`,
      `    __safeScrollUp();`,
      `    sleep(random(2200, 3400));`,
      `  }`,
      `})();`,
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "crossReturn") {
    const staySec = Math.max(0, Math.round(waitSec || 10));
    const dirLabel = gestureDir === "left" ? "向左" : "向右";
    const lines = [
      `// [TAP:crossReturn] 跨 App 停留 ${staySec} 秒 → 底部手势条${dirLabel}横滑切回原 App`,
      `__waitAndReturn(${staySec}, ${JSON.stringify(gestureDir)}, ${JSON.stringify(resolvedHostPkg)}, ${JSON.stringify(anchorExpr)});`,
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "safeBack") {
    const lines = [
      `// [TAP:safeBack] 安全返回（检测锚点防多退）`,
      `__safeBackToAnchor(3, ${JSON.stringify(anchorExpr)});`,
      ...(waitMs > 0 ? [`sleep(${waitMs});`] : []),
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "anchor") {
    const expr = (node ? buildSelectorExprForNode(node, allNodes) : "") || anchorExpr || "";
    const lines = [
      `// [TAP:anchor] 标记返回锚点「${label}」`,
      `var __anchorExpr = ${JSON.stringify(expr)};`,
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  // Default: click with bounds-center + ratio fallback when ratioCoords guard is enabled
  const resolved = node ? resolveEffectiveClickTarget(node, allNodes) : null;
  const effectiveNode = resolved?.target ?? node;
  const rowAnchor = resolved?.anchorText ?? "";
  const effectiveRatio = effectiveNode
    ? computeNodeRatio(effectiveNode, snapshot?.screen)
    : [rxVal, ryVal];
  const [erx, ery] = effectiveRatio;
  const effectiveLabel = effectiveNode ? formatNodeSemanticLabel(effectiveNode, allNodes) : label;
  const clickTitle =
    rowAnchor && effectiveLabel && rowAnchor !== effectiveLabel
      ? `${rowAnchor} · ${effectiveLabel}`
      : effectiveLabel;

  const expr = effectiveNode ? buildSelectorExprForNode(effectiveNode, allNodes) : "";
  const findTimeout = onMissing === "retry" ? 6000 : 3000;
  if (!expr) {
    const lines = [
      `// [TAP:click] 比例坐标点「${clickTitle}」`,
      `__clickRatioFallback(${erx}, ${ery});`,
      ...(waitMs > 0 ? [`sleep(${waitMs});`] : []),
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  const missingLines =
    onMissing === "pause"
      ? [
          `    toastLog(${JSON.stringify(`未找到「${clickTitle}」，请手动处理后继续`)});`,
          `    sleep(8000);`,
        ]
      : [
          `    if (__clickRatioFallback(${erx}, ${ery})) {`,
          ...(waitMs > 0 ? [`      sleep(${waitMs});`] : []),
          `    }`,
        ];

  const primaryLocalCount = effectiveNode
    ? (proposeSelectors(effectiveNode, allNodes)[0]?.localCount ?? 1)
    : 1;
  const useNearAnchor = Boolean(
    effectiveNode && rowAnchor && (resolved?.redirectedFromParent || primaryLocalCount > 1),
  );
  const primaryFind = useNearAnchor
    ? `__findNearAnchor(textContains(${JSON.stringify(rowAnchor)}), ${expr}, 160, ${findTimeout})`
    : `__findVisibleOne(${expr}, ${findTimeout})`;

  // 非重名/非锚点定位才做普通降级选择器，避免同名按钮降级点到屏幕第一个。
  const fallbackExprs =
    effectiveNode && !useNearAnchor
      ? [
          effectiveNode.desc.trim() ? `desc(${JSON.stringify(effectiveNode.desc.trim())})` : "",
          effectiveNode.text.trim() ? `text(${JSON.stringify(effectiveNode.text.trim())})` : "",
          effectiveNode.text.trim()
            ? `textContains(${JSON.stringify(effectiveNode.text.trim().slice(0, 12))})`
            : "",
          effectiveNode.id.trim() ? `id(${JSON.stringify(shortId(effectiveNode.id.trim()))})` : "",
        ].filter((item) => item && item !== expr)
      : [];
  const uniqueFallbacks = fallbackExprs.filter((item, idx) => fallbackExprs.indexOf(item) === idx);

  const lines = [
    `// [TAP:click] 点击「${clickTitle}」`,
    `(function () {`,
    `  __guardCheck();`,
    `  var __el = null;`,
    `  try { __el = ${primaryFind}; } catch (e) {}`,
    ...uniqueFallbacks.map(
      (item) => `  if (!__el) { try { __el = __findVisibleOne(${item}, 1200); } catch (e) {} }`,
    ),
    `  if (__el) {`,
    `    if (!__clickByBounds(__el)) __clickRatioFallback(${erx}, ${ery});`,
    ...(waitMs > 0 ? [`    sleep(${waitMs});`] : []),
    `  } else {`,
    ...missingLines,
    `  }`,
    `})();`,
  ];
  return { type: "rawJs", params: { code: lines.join("\n") } };
}

/**
 * Builds a sanitized, Rhino-safe `http.request` rawJs block from a ProxyPin flow or snippet.
 * Wraps execution in an IIFE + try/catch so multiple HTTP steps never collide on `const res`.
 */
export function buildHttpRequestBlock(options: BuildHttpRequestBlockOptions): {
  type: BlockType;
  params: Block["params"];
} {
  const method = (options.method ?? "GET").toUpperCase();
  const safeUrl = redactUrlParams((options.url ?? "").trim());

  let title = (options.label ?? "").trim();
  if (!title) {
    if (safeUrl) {
      try {
        const parsed = new URL(safeUrl);
        title = `${method} ${parsed.host}${parsed.pathname}`.slice(0, 48);
      } catch {
        title = `${method} ${safeUrl}`.slice(0, 48);
      }
    } else {
      title = `${method} 网络请求`;
    }
  }

  let bodySnippet = "";
  if (options.snippet && options.snippet.trim()) {
    bodySnippet = options.snippet
      .trim()
      .split("\n")
      .map((line) => `    ${line}`)
      .join("\n");
  } else {
    const headerLines: string[] = [];
    let contentType = options.contentType ?? "";
    for (const [key, value] of Object.entries(options.headers ?? {})) {
      const lower = key.trim().toLowerCase();
      if (!lower || SKIPPED_HTTP_HEADERS.has(lower)) continue;
      if (lower === "content-type" && !contentType) contentType = value;
      if (SENSITIVE_HTTP_HEADER_RE.test(key)) {
        headerLines.push(
          `        ${JSON.stringify(key)}: ${JSON.stringify(REDACTED_HEADER_PLACEHOLDER)}, // 已脱敏，运行前请替换为有效凭证`,
        );
      } else {
        headerLines.push(`        ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
      }
    }

    const optLines: string[] = [`      method: ${JSON.stringify(method)},`];
    if (headerLines.length > 0) {
      optLines.push(`      headers: {\n${headerLines.join("\n")}\n      },`);
    }
    const hasBody =
      options.body !== undefined &&
      options.body !== null &&
      !(typeof options.body === "string" && options.body.length === 0) &&
      method !== "GET" &&
      method !== "HEAD";
    if (hasBody) {
      if (typeof options.body === "string") {
        const trimmed = options.body.trim();
        if (
          (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
          (trimmed.startsWith("[") && trimmed.endsWith("]"))
        ) {
          try {
            const safeJson = redactJsonValue(JSON.parse(trimmed));
            optLines.push(
              `      contentType: ${JSON.stringify(contentType || "application/json")},`,
            );
            optLines.push(
              `      body: JSON.stringify(${JSON.stringify(safeJson, null, 2).replace(/\n/g, "\n      ")}),`,
            );
          } catch {
            if (contentType) optLines.push(`      contentType: ${JSON.stringify(contentType)},`);
            optLines.push(`      body: ${JSON.stringify(options.body)},`);
          }
        } else {
          if (contentType) optLines.push(`      contentType: ${JSON.stringify(contentType)},`);
          optLines.push(`      body: ${JSON.stringify(options.body)},`);
        }
      } else {
        const safeJson = redactJsonValue(options.body);
        optLines.push(`      contentType: ${JSON.stringify(contentType || "application/json")},`);
        optLines.push(
          `      body: JSON.stringify(${JSON.stringify(safeJson, null, 2).replace(/\n/g, "\n      ")}),`,
        );
      }
    }

    bodySnippet = [
      `    var res = http.request(${JSON.stringify(safeUrl)}, {`,
      ...optLines,
      `    });`,
      `    console.log("status:", res.statusCode);`,
      `    console.log(res.body.string());`,
    ].join("\n");
  }

  const lines = [
    `// [TAP:httpRequest] ${title}`,
    `(function () {`,
    `  try {`,
    bodySnippet,
    `  } catch (err) {`,
    `    console.error("HTTP 请求失败:", err);`,
    `  }`,
    `})();`,
  ];

  return {
    type: "rawJs",
    params: { code: lines.join("\n") },
  };
}

/**
 * Translates any Block into plain, beginner-friendly Chinese copy without exposing raw code jargon.
 */
export function describeBlockHuman(block: Block): {
  title: string;
  subtitle: string;
  tag: string;
  tone: "accent" | "cyan" | "warn" | "neutral";
} {
  if (block.type === "rawJs") {
    const raw = typeof block.params?.code === "string" ? block.params.code : "";
    const firstLine = raw.split("\n")[0]?.trim() ?? "";
    if (firstLine.startsWith("// [TAP:crossReturn]")) {
      return {
        title: firstLine.replace("// [TAP:crossReturn]", "").trim(),
        subtitle: "底部手势条横滑切回 · 保留原任务栈",
        tag: "跨 App",
        tone: "warn",
      };
    }
    if (firstLine.startsWith("// [TAP:ocrClick]")) {
      return {
        title: firstLine.replace("// [TAP:ocrClick]", "").trim(),
        subtitle: "OCR 找字优先 + 比例坐标兜底",
        tag: "找字/坐标",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:browse]")) {
      return {
        title: firstLine.replace("// [TAP:browse]", "").trim(),
        subtitle: "安全区慢滑 · 自动清理挽留弹窗",
        tag: "慢滑",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:swipeDir]")) {
      return {
        title: firstLine.replace("// [TAP:swipeDir]", "").trim(),
        subtitle: "按屏幕比例安全滑动，适配各分辨率",
        tag: "滑动",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:waitSec]")) {
      return {
        title: firstLine.replace("// [TAP:waitSec]", "").trim(),
        subtitle: "页面静态停留，等待加载或计时",
        tag: "等待",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:waitCountdown]")) {
      return {
        title: firstLine.replace("// [TAP:waitCountdown]", "").trim(),
        subtitle: "监测页面倒计时/已完成提示，结束后自动继续",
        tag: "倒计时",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:httpRequest]")) {
      return {
        title: firstLine.replace("// [TAP:httpRequest]", "").trim(),
        subtitle: "ProxyPin 脱敏接口请求 · 运行前请检查凭证",
        tag: "网络请求",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:safeBack]")) {
      return {
        title: firstLine.replace("// [TAP:safeBack]", "").trim(),
        subtitle: "回到锚点即停，防止退过头",
        tag: "安全返回",
        tone: "warn",
      };
    }
    if (firstLine.startsWith("// [TAP:anchor]")) {
      return {
        title: firstLine.replace("// [TAP:anchor]", "").trim(),
        subtitle: "用于防多退和跨 App 切回校验",
        tag: "安全锚点",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:click]")) {
      return {
        title: firstLine.replace("// [TAP:click]", "").trim(),
        subtitle: "坐标居中点击，防 H5 点不中",
        tag: "点击",
        tone: "accent",
      };
    }
  }

  if (block.type === "inputText") {
    const p = block.params ?? {};
    const val = String(p.value !== undefined && p.value !== "" ? p.value : (p.text ?? ""));
    const target = p.id
      ? `id("${p.id}")`
      : p.desc
        ? `desc("${p.desc}")`
        : p.targetText
          ? `text("${p.targetText}")`
          : "当前输入框";
    return {
      title: `输入文字「${val}」`,
      subtitle: `目标：${target}`,
      tag: "输入",
      tone: "accent",
    };
  }

  const base = describeBlock(block);
  const isControl = block.type === "if" || block.type === "flow";
  const isEnv =
    block.type === "waitForAccessibility" ||
    block.type === "keepAwake" ||
    block.type === "sleep" ||
    block.type === "toast" ||
    block.type === "log" ||
    block.type === "launchApp" ||
    block.type === "waitForElement";
  return {
    title: base.title,
    subtitle: base.detail,
    tag: isControl ? "控制流" : isEnv ? "环境" : "步骤",
    tone: isControl ? "warn" : isEnv ? "cyan" : "accent",
  };
}

export type GuardedScript = {
  code: string;
  /** Number of helper lines inserted before the original script. */
  lineOffset: number;
};

/**
 * Prepends lightweight runtime helper functions only when the generated code actually references
 * Studio tap helpers. Keeps existing non-tap projects completely untouched.
 */
export function wrapScriptWithGuardsWithOffset(code: string, guards: StudioGuards): GuardedScript {
  const needsHelpers =
    /__rx\(|__ry\(|__clickByBounds\(|__clickRatioFallback\(|__findVisibleOne\(|__findNearAnchor\(|__isInScreen\(|__waitAndReturn\(|__waitCountdown\(|__hasActiveCountdown\(|__smartTapImage\(|__safeScrollUp\(|__swipeDir\(|__guardCheck\(|__safeBackToAnchor\(|__matchesAnchor\(|__hasAnyText\(|__anchorExpr\b/.test(
      code,
    );

  if (!needsHelpers) return { code, lineOffset: 0 };

  const helperLines: string[] = [
    "// === Studio 自动注入防翻车运行时助手 ===",
    `var __RATIO_COORDS_ENABLED = ${guards.ratioCoords ? "true" : "false"};`,
    'var __INITIAL_HOST_PKG = "";',
    'var __anchorExpr = "";',
    "var __SELF_PKG_RE = /autojs6|org\\.autojs/i;",
    "function __isSelfPkg(pkg) {",
    "  if (!pkg) return true;",
    "  return __SELF_PKG_RE.test(String(pkg));",
    "}",
    "function __getInitialHostPkg() {",
    "  if (__INITIAL_HOST_PKG) return __INITIAL_HOST_PKG;",
    "  try {",
    '    if (typeof currentPackage === "function") {',
    '      var pkg = String(currentPackage() || "");',
    "      if (pkg && !__isSelfPkg(pkg)) __INITIAL_HOST_PKG = pkg;",
    "    }",
    "  } catch (e) {}",
    "  return __INITIAL_HOST_PKG;",
    "}",
    "function __screenSize() {",
    '  var w = typeof device !== "undefined" && device.width > 0 ? device.width : 1080;',
    '  var h = typeof device !== "undefined" && device.height > 0 ? device.height : 2400;',
    "  return { w: w, h: h };",
    "}",
    "function __isInScreen(b) {",
    "  if (!b) return false;",
    "  var s = __screenSize();",
    '  var bw = typeof b.width === "function" ? b.width() : b.right - b.left;',
    '  var bh = typeof b.height === "function" ? b.height() : b.bottom - b.top;',
    '  var left = typeof b.left === "number" ? b.left : (typeof b.centerX === "function" ? b.centerX() - bw / 2 : 0);',
    '  var top = typeof b.top === "number" ? b.top : (typeof b.centerY === "function" ? b.centerY() - bh / 2 : 0);',
    '  var right = typeof b.right === "number" ? b.right : left + bw;',
    '  var bottom = typeof b.bottom === "number" ? b.bottom : top + bh;',
    "  return bw > 0 && bh > 0 && right > 0 && bottom > 0 && left < s.w && top < s.h;",
    "}",
    "function __findVisibleOne(sel, timeoutMs) {",
    "  if (!sel) return null;",
    "  var waitMs = timeoutMs > 0 ? timeoutMs : 0;",
    "  var deadline = Date.now() + waitMs;",
    '  if (typeof sel.find !== "function") {',
    '    return typeof sel.findOne === "function" ? sel.findOne(waitMs) : null;',
    "  }",
    "  for (var iter = 0; iter < 150; iter++) {",
    "    try {",
    "      var list = sel.find();",
    "      var count = 0;",
    '      if (list) count = typeof list.size === "function" ? list.size() : (list.length || 0);',
    "      for (var i = 0; i < 256; i++) {",
    "        if (i >= count) break;",
    '        var node = typeof list.get === "function" ? list.get(i) : list[i];',
    '        if (node && typeof node.bounds === "function" && __isInScreen(node.bounds())) return node;',
    "      }",
    "    } catch (e) {}",
    "    if (Date.now() >= deadline) break;",
    "    sleep(200);",
    "  }",
    "  return null;",
    "}",
    "function __findNearAnchor(anchorSel, targetSel, maxDy, timeoutMs) {",
    "  if (!targetSel) return null;",
    "  if (!anchorSel) return __findVisibleOne(targetSel, timeoutMs);",
    "  var waitMs = timeoutMs > 0 ? timeoutMs : 0;",
    "  var deadline = Date.now() + waitMs;",
    "  var tol = maxDy > 0 ? maxDy : 160;",
    "  for (var iter = 0; iter < 150; iter++) {",
    "    var anchor = __findVisibleOne(anchorSel, 0);",
    '    if (anchor && typeof anchor.bounds === "function") {',
    "      var ab = anchor.bounds();",
    '      var ay = typeof ab.centerY === "function" ? ab.centerY() : Math.round((ab.top + ab.bottom) / 2);',
    "      try {",
    '        var list = typeof targetSel.find === "function" ? targetSel.find() : null;',
    '        var count = list ? (typeof list.size === "function" ? list.size() : (list.length || 0)) : 0;',
    "        var best = null;",
    "        var bestDy = tol + 1;",
    "        for (var i = 0; i < 256; i++) {",
    "          if (i >= count) break;",
    '          var cand = typeof list.get === "function" ? list.get(i) : list[i];',
    '          if (!cand || typeof cand.bounds !== "function") continue;',
    "          var cb = cand.bounds();",
    "          if (!__isInScreen(cb)) continue;",
    '          var cy = typeof cb.centerY === "function" ? cb.centerY() : Math.round((cb.top + cb.bottom) / 2);',
    "          var dy = Math.abs(cy - ay);",
    "          if (dy <= tol && dy < bestDy) { best = cand; bestDy = dy; }",
    "        }",
    "        if (best) return best;",
    "      } catch (e) {}",
    "    }",
    "    if (Date.now() >= deadline) break;",
    "    sleep(200);",
    "  }",
    "  return null;",
    "}",
    "function __rx(r) { return Math.round(__screenSize().w * r); }",
    "function __ry(r) { return Math.round(__screenSize().h * r); }",
    "function __safeScrollUp() { swipe(__rx(0.5), __ry(0.62), __rx(0.5), __ry(0.38), 420); }",
    "function __swipeDir(dir, duration, span) {",
    '  var isHalf = span === "half";',
    "  var d = duration || (isHalf ? 500 : 420);",
    "  var vLo = isHalf ? 0.28 : 0.38;",
    "  var vHi = isHalf ? 0.72 : 0.62;",
    "  var hLo = isHalf ? 0.18 : 0.28;",
    "  var hHi = isHalf ? 0.82 : 0.72;",
    '  if (dir === "down") return swipe(__rx(0.5), __ry(vLo), __rx(0.5), __ry(vHi), d);',
    '  if (dir === "left") return swipe(__rx(hHi), __ry(0.5), __rx(hLo), __ry(0.5), d);',
    '  if (dir === "right") return swipe(__rx(hLo), __ry(0.5), __rx(hHi), __ry(0.5), d);',
    "  return swipe(__rx(0.5), __ry(vHi), __rx(0.5), __ry(vLo), d);",
    "}",
    "function __hasActiveCountdown() {",
    "  var re = /(还剩|倒计时|浏览\\s*\\d+\\s*[秒sS]|\\d+\\s*[秒sS](后|领|完|得)|^\\d{1,2}\\s*[秒sS]$)/;",
    "  try {",
    '    if (typeof textMatches === "function" && __findVisibleOne(textMatches(re), 0)) return true;',
    "  } catch (e1) {}",
    "  try {",
    '    if (typeof descMatches === "function" && __findVisibleOne(descMatches(re), 0)) return true;',
    "  } catch (e2) {}",
    "  return false;",
    "}",
    "function __waitCountdown(maxSec, scrollWhileWait) {",
    "  var totalMs = Math.max(3, maxSec || 15) * 1000;",
    "  var startAt = Date.now();",
    "  var endAt = startAt + totalMs;",
    '  var doneWords = ["已完成", "点击立即返回", "任务完成", "浏览完成", "已领取", "去领取"];',
    "  var sawCountdown = false;",
    "  var lastSwipeAt = startAt;",
    "  for (var wk = 0; wk < 300; wk++) {",
    "    __guardCheck();",
    "    var hasCd = __hasActiveCountdown();",
    "    if (hasCd) sawCountdown = true;",
    "    var elapsed = Date.now() - startAt;",
    "    if (__hasAnyText(doneWords) && (!hasCd || elapsed >= 2000)) {",
    "      sleep(800);",
    "      return true;",
    "    }",
    "    if (Date.now() >= endAt) break;",
    "    if (scrollWhileWait && Date.now() - lastSwipeAt >= 2600) {",
    '      var cur = "";',
    '      try { if (typeof currentPackage === "function") cur = String(currentPackage() || ""); } catch (eP) {}',
    "      if (!cur || !__isSelfPkg(cur)) {",
    "        __safeScrollUp();",
    "        lastSwipeAt = Date.now();",
    "      }",
    "    }",
    "    sleep(900);",
    "  }",
    "  if (sawCountdown && __hasActiveCountdown()) {",
    "    for (var gk = 0; gk < 6; gk++) {",
    "      sleep(800);",
    "      if (__hasAnyText(doneWords) || !__hasActiveCountdown()) break;",
    "    }",
    "  }",
    "  return true;",
    "}",
    "function __clickRatioFallback(rxVal, ryVal) {",
    "  if (!__RATIO_COORDS_ENABLED) return false;",
    '  if (typeof rxVal !== "number" || typeof ryVal !== "number") return false;',
    "  click(__rx(rxVal), __ry(ryVal));",
    "  return true;",
    "}",
    "function __isWebViewNode(node) {",
    "  try {",
    "    var cur = node;",
    "    for (var up = 0; up < 12; up++) {",
    "      if (!cur) break;",
    '      var cls = typeof cur.className === "function" ? String(cur.className() || "") : "";',
    '      if (cls.indexOf("WebView") >= 0 || cls.indexOf("X5WebView") >= 0) return true;',
    '      cur = typeof cur.parent === "function" ? cur.parent() : null;',
    "    }",
    "    return false;",
    "  } catch (e) {",
    "    return false;",
    "  }",
    "}",
    "function __inSafeClickBounds(b) {",
    "  if (!__isInScreen(b)) return false;",
    "  var s = __screenSize();",
    '  var cx = typeof b.centerX === "function" ? b.centerX() : Math.round((b.left + b.right) / 2);',
    '  var cy = typeof b.centerY === "function" ? b.centerY() : Math.round((b.top + b.bottom) / 2);',
    "  return cx > 16 && cx < s.w - 16 && cy > 48 && cy < s.h - 48;",
    "}",
    "function __clickByBounds(node, fallbackRx, fallbackRy) {",
    "  if (!node) return __clickRatioFallback(fallbackRx, fallbackRy);",
    "  if (__RATIO_COORDS_ENABLED) {",
    '    var b = typeof node.bounds === "function" ? node.bounds() : node;',
    "    if (__inSafeClickBounds(b)) {",
    "      var s = __screenSize();",
    '      var bw = typeof b.width === "function" ? b.width() : b.right - b.left;',
    '      var bh = typeof b.height === "function" ? b.height() : b.bottom - b.top;',
    '      var bl = typeof b.left === "number" ? b.left : (typeof b.centerX === "function" ? b.centerX() - bw / 2 : 0);',
    '      var bt = typeof b.top === "number" ? b.top : (typeof b.centerY === "function" ? b.centerY() - bh / 2 : 0);',
    '      var br = typeof b.right === "number" ? b.right : bl + bw;',
    '      var bb = typeof b.bottom === "number" ? b.bottom : bt + bh;',
    "      var cl = Math.max(17, Math.min(s.w - 17, bl));",
    "      var ct = Math.max(49, Math.min(s.h - 49, bt));",
    "      var cr = Math.max(cl, Math.min(s.w - 17, br));",
    "      var cb = Math.max(ct, Math.min(s.h - 49, bb));",
    "      click(Math.round((cl + cr) / 2), Math.round((ct + cb) / 2));",
    "      return true;",
    "    }",
    "  }",
    "  var isWeb = __isWebViewNode(node);",
    '  if (!isWeb && typeof node.clickable === "function" && node.clickable()) {',
    "    try {",
    "      if (node.click()) return true;",
    "    } catch (e) {}",
    "  }",
    "  if (!isWeb) {",
    "    var p = node;",
    "    for (var step = 0; step < 6; step++) {",
    '      p = p && typeof p.parent === "function" ? p.parent() : null;',
    "      if (!p) break;",
    '      if (typeof p.clickable === "function" && p.clickable() && p.click()) return true;',
    "    }",
    "  }",
    "  return __clickRatioFallback(fallbackRx, fallbackRy);",
    "}",
    "function __hasAnyText(words) {",
    "  if (!words || !words.length) return false;",
    "  for (var i = 0; i < 64; i++) {",
    "    if (i >= words.length) break;",
    '    var kw = String(words[i] || "");',
    "    if (!kw) continue;",
    "    if (textContains(kw).exists() || descContains(kw).exists()) return true;",
    "  }",
    "  return false;",
    "}",
    "function __isSelectorMethod(name) {",
    "  switch (name) {",
    '    case "id": case "idMatches": case "idEndsWith": case "idStartsWith":',
    '    case "text": case "textContains": case "textMatches": case "textStartsWith": case "textEndsWith":',
    '    case "desc": case "descContains": case "descMatches": case "descStartsWith": case "descEndsWith":',
    '    case "className": case "classNameMatches": case "depth": case "indexInParent":',
    "      return true;",
    "    default:",
    "      return false;",
    "  }",
    "}",
    "function __applySelectorPart(sel, method, arg) {",
    "  switch (method) {",
    '    case "id": return sel ? sel.id(arg) : id(arg);',
    '    case "idMatches": return sel ? sel.idMatches(arg) : idMatches(arg);',
    '    case "idEndsWith": return sel ? sel.idEndsWith(arg) : idEndsWith(arg);',
    '    case "idStartsWith": return sel ? sel.idStartsWith(arg) : idStartsWith(arg);',
    '    case "text": return sel ? sel.text(arg) : text(arg);',
    '    case "textContains": return sel ? sel.textContains(arg) : textContains(arg);',
    '    case "textMatches": return sel ? sel.textMatches(arg) : textMatches(arg);',
    '    case "textStartsWith": return sel ? sel.textStartsWith(arg) : textStartsWith(arg);',
    '    case "textEndsWith": return sel ? sel.textEndsWith(arg) : textEndsWith(arg);',
    '    case "desc": return sel ? sel.desc(arg) : desc(arg);',
    '    case "descContains": return sel ? sel.descContains(arg) : descContains(arg);',
    '    case "descMatches": return sel ? sel.descMatches(arg) : descMatches(arg);',
    '    case "descStartsWith": return sel ? sel.descStartsWith(arg) : descStartsWith(arg);',
    '    case "descEndsWith": return sel ? sel.descEndsWith(arg) : descEndsWith(arg);',
    '    case "className": return sel ? sel.className(arg) : className(arg);',
    '    case "classNameMatches": return sel ? sel.classNameMatches(arg) : classNameMatches(arg);',
    '    case "depth": return sel ? sel.depth(arg) : depth(arg);',
    '    case "indexInParent": return sel ? sel.indexInParent(arg) : indexInParent(arg);',
    "    default: return null;",
    "  }",
    "}",
    "function __matchesAnchor(anchorExpr) {",
    '  var raw = String(anchorExpr || "").trim();',
    "  if (!raw) return false;",
    "  try {",
    "    var head = /^([A-Za-z_][A-Za-z0-9_]*)\\s*\\(/.exec(raw);",
    "    if (!head || !__isSelectorMethod(head[1])) {",
    "      return textContains(raw).exists() || descContains(raw).exists();",
    "    }",
    "    var pos = 0;",
    "    var len = raw.length;",
    "    var sel = null;",
    "    for (var seg = 0; seg < 32; seg++) {",
    "      if (pos >= len) break;",
    "      for (var ws1 = 0; ws1 < 64; ws1++) {",
    '        if (pos >= len || (raw.charAt(pos) !== " " && raw.charAt(pos) !== "\\t" && raw.charAt(pos) !== "\\n")) break;',
    "        pos++;",
    "      }",
    "      if (sel) {",
    '        if (raw.charAt(pos) !== ".") break;',
    "        pos++;",
    "      }",
    "      var m = /^([A-Za-z_][A-Za-z0-9_]*)\\s*\\(/.exec(raw.slice(pos));",
    "      if (!m || !__isSelectorMethod(m[1])) return false;",
    "      var method = m[1];",
    "      pos += m[0].length;",
    "      for (var ws2 = 0; ws2 < 64; ws2++) {",
    '        if (pos >= len || raw.charAt(pos) !== " ") break;',
    "        pos++;",
    "      }",
    "      var ch = raw.charAt(pos);",
    "      var arg = null;",
    "      if (ch === '\"' || ch === \"'\") {",
    "        var quote = ch;",
    "        var start = pos;",
    "        pos++;",
    "        for (var qk = 0; qk < 1024; qk++) {",
    "          if (pos >= len) break;",
    "          var c = raw.charAt(pos);",
    '          if (c === "\\\\") { pos += 2; continue; }',
    "          if (c === quote) { pos++; break; }",
    "          pos++;",
    "        }",
    "        var token = raw.slice(start, pos);",
    "        if (quote === '\"') arg = JSON.parse(token);",
    '        else arg = token.slice(1, -1).replace(/\\\\(.)/g, "$1");',
    '      } else if (ch === "/") {',
    "        pos++;",
    "        var patStart = pos;",
    "        var inClass = false;",
    "        for (var rk = 0; rk < 1024; rk++) {",
    "          if (pos >= len) break;",
    "          var rc = raw.charAt(pos);",
    '          if (rc === "\\\\") { pos += 2; continue; }',
    '          if (rc === "[") inClass = true;',
    '          else if (rc === "]" && inClass) inClass = false;',
    '          else if (rc === "/" && !inClass) break;',
    "          pos++;",
    "        }",
    "        var pattern = raw.slice(patStart, pos);",
    '        if (raw.charAt(pos) === "/") pos++;',
    "        var flagStart = pos;",
    "        for (var fk = 0; fk < 16; fk++) {",
    "          if (pos >= len || !/[gimsuy]/.test(raw.charAt(pos))) break;",
    "          pos++;",
    "        }",
    "        arg = new RegExp(pattern, raw.slice(flagStart, pos));",
    "      } else {",
    "        var numStart = pos;",
    "        for (var nk = 0; nk < 64; nk++) {",
    '          if (pos >= len || raw.charAt(pos) === ")") break;',
    "          pos++;",
    "        }",
    "        var numToken = raw.slice(numStart, pos).trim();",
    "        arg = /^-?\\d+$/.test(numToken) ? parseInt(numToken, 10) : numToken;",
    "      }",
    "      for (var ws3 = 0; ws3 < 64; ws3++) {",
    '        if (pos >= len || raw.charAt(pos) !== " ") break;',
    "        pos++;",
    "      }",
    '      if (raw.charAt(pos) !== ")") return false;',
    "      pos++;",
    "      sel = __applySelectorPart(sel, method, arg);",
    "      if (!sel) return false;",
    "    }",
    "    return Boolean(sel && sel.exists());",
    "  } catch (e) {",
    "    return false;",
    "  }",
    "}",
  ];
  if (/__smartTapImage\(/.test(code)) {
    helperLines.push(
      "function __smartTapImage(keyword, rxVal, ryVal) {",
      '  if (typeof __ensureScreenCapture === "function") __ensureScreenCapture();',
      '  if (keyword && typeof ocr !== "undefined") {',
      "    try {",
      "      var res = ocr.detect();",
      "      for (var i = 0; i < 512; i++) {",
      "        if (!res || i >= res.length) break;",
      '        var label = String((res[i] && (res[i].label || res[i].text)) || "");',
      "        if (label && label.indexOf(keyword) >= 0 && res[i].bounds) {",
      "          click(res[i].bounds.centerX(), res[i].bounds.centerY());",
      "          return true;",
      "        }",
      "      }",
      "    } catch (e) {}",
      "  }",
      "  if (__clickRatioFallback(rxVal, ryVal)) return true;",
      '  console.warn("OCR 未找到「" + keyword + "」，且已关闭比例坐标兜底");',
      "  return false;",
      "}",
    );
  }
  helperLines.push("function __guardCheck() {");

  if (guards.pauseOnCaptcha) {
    helperLines.push(
      "  if (__findVisibleOne(textMatches(/检测到安全风险|京东验证|安全验证|向右滑动|拼图验证|拖动滑块|请完成验证/), 0)) {",
      '    toastLog("检测到安全验证，已暂停等待手动处理");',
      "    for (var rk = 0; rk < 40; rk++) {",
      "      sleep(1500);",
      "      if (!__findVisibleOne(textMatches(/检测到安全风险|京东验证|安全验证|向右滑动|拼图验证|拖动滑块|请完成验证/), 0)) break;",
      "    }",
      "  }",
    );
  }
  if (guards.autoDismissPopups) {
    helperLines.push(
      '  var curPkg = "";',
      '  try { if (typeof currentPackage === "function") curPkg = String(currentPackage() || ""); } catch (ePkg) {}',
      "  if (/packageinstaller|heytap\\.market|oplus\\.market|xiaomi\\.market|appmarket/i.test(curPkg)) {",
      "    back(); sleep(600); return;",
      "  }",
      "  if (__findVisibleOne(textMatches(/定位服务未开启|使用您的定位信息|开启定位权限/), 0)) {",
      "    var locCancel = __findVisibleOne(textMatches(/^(取消|暂不开启|以后再说|拒绝)$/), 0);",
      "    if (locCancel) { __clickByBounds(locCancel); sleep(500); }",
      "  }",
      "  if (__findVisibleOne(textMatches(/立即安装|继续安装|允许安装|未知来源|应用市场/), 0)) {",
      "    var instCancel = __findVisibleOne(textMatches(/^(取消|拒绝|暂不安装|退出)$/), 0);",
      "    if (instCancel) { __clickByBounds(instCancel); sleep(500); }",
      "  }",
      "  var pop = __findVisibleOne(textMatches(/放弃优惠|狠心离开|坚持离开|残忍离开|确认离开|开心收下|我知道了/), 0);",
      "  if (pop) { __clickByBounds(pop); sleep(600); }",
    );
  }
  helperLines.push("}");

  helperLines.push(
    "function __swipeBottomBar(dir) {",
    "  var y = __ry(0.985);",
    '  var fromX = dir === "left" ? __rx(0.82) : __rx(0.18);',
    '  var toX = dir === "left" ? __rx(0.18) : __rx(0.82);',
    "  gesture(260, [fromX, y], [toX, y]);",
    "  sleep(1100);",
    "}",
    "function __safeBackToAnchor(maxTries, anchorExpr) {",
    "  var limit = maxTries || 3;",
    "  var targetAnchor = anchorExpr || __anchorExpr;",
    "  for (var i = 0; i < limit; i++) {",
    "    if (targetAnchor && __matchesAnchor(targetAnchor)) return true;",
    "    back();",
    "    sleep(1200);",
    "    __guardCheck();",
    "  }",
    "  return Boolean(targetAnchor && __matchesAnchor(targetAnchor));",
    "}",
    "function __waitAndReturn(staySec, dir, hostPkg, anchorExpr) {",
    "  hostPkg = hostPkg || __getInitialHostPkg();",
    "  var targetAnchor = anchorExpr || __anchorExpr;",
    "  var endAt = Date.now() + (staySec || 10) * 1000;",
    "  while (Date.now() < endAt) {",
    "    __guardCheck();",
    "    __safeScrollUp();",
    "    sleep(2200);",
    "  }",
    "  var retBtn = textMatches(/已完成|立即返回|返回领取|去领取/i).findOnce();",
    "  if (retBtn) { __clickByBounds(retBtn); sleep(1200); }",
    "  if (hostPkg && currentPackage() !== hostPkg) {",
    '    __swipeBottomBar(dir || "right");',
    "  }",
    "  if (hostPkg && currentPackage() !== hostPkg) {",
    '    __swipeBottomBar(dir === "left" ? "right" : "left");',
    "  }",
    "  __guardCheck();",
    "  if (targetAnchor) __safeBackToAnchor(2, targetAnchor);",
    "}",
    "",
  );

  const strictMatch = code.match(/^("use strict";\r?\n+)/);
  const lineOffset = helperLines.length;
  if (strictMatch) {
    const rest = code.slice(strictMatch[0].length);
    return { code: `${strictMatch[0]}${helperLines.join("\n")}\n${rest}`, lineOffset };
  }
  return { code: `${helperLines.join("\n")}\n${code}`, lineOffset };
}

export function wrapScriptWithGuards(code: string, guards: StudioGuards): string {
  return wrapScriptWithGuardsWithOffset(code, guards).code;
}
