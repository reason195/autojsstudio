import { proposeSelectors, shortId } from "../autojs/selector-codegen";
import { isRecord } from "../shared/guards";
import {
  formatNodeSemanticLabel,
  resolveEffectiveClickTarget,
  type GestureDirection,
  type TapActionKind,
} from "../studio/tap-builder";
import type { McpTool } from "./client";
import { parseToolResultText } from "./device-info";
import { classifyToolFailure } from "./error-codes";
import type { McpSession } from "./session";
import type { UiNode, UiSnapshot } from "./ui-tree";

export type SwipeDirection = "up" | "down" | "left" | "right";

export type SwipeSpan = "step" | "half";

export type DeviceTapAction = TapActionKind | "swipeDir" | "waitForElement" | "launchApp";

export type ExecuteTapActionOptions = {
  node?: UiNode | null;
  snapshot?: UiSnapshot | null;
  ratioPoint?: [number, number];
  inputText?: string;
  waitSec?: number;
  swipeDir?: SwipeDirection;
  swipeSpan?: SwipeSpan;
  gestureDir?: GestureDirection;
  packageName?: string;
  appName?: string;
  hostPackage?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type DeviceActionExecutionResult = {
  ok: boolean;
  toolName?: string;
  skipped?: boolean;
  message: string;
  raw?: unknown;
};

export type SaveScriptResult = {
  ok: boolean;
  path: string;
  message: string;
  raw?: unknown;
};

export type SelectorCheckResult = {
  count: number | null;
  unique: boolean;
  explanation?: string;
  selector: Record<string, string | number | boolean>;
};

const ALLOWED_MCP_SELECTOR_KEYS = new Set([
  "text",
  "textContains",
  "textMatches",
  "desc",
  "descContains",
  "descMatches",
  "id",
  "idMatches",
  "className",
  "classNameMatches",
  "clickable",
  "enabled",
  "scrollable",
  "depth",
]);

function findToolByName(tools: McpTool[], name: string): McpTool | undefined {
  const target = name.toLowerCase();
  return tools.find((tool) => tool.name.toLowerCase() === target);
}

function unwrapMcpPayload(result: unknown): unknown {
  if (isRecord(result) && result.structuredContent !== undefined) {
    return result.structuredContent;
  }
  const text = parseToolResultText(result);
  if (!text) return result;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return text;
    }
  }
  return text;
}

function extractToolError(toolName: string, result: unknown): string | undefined {
  const classified = classifyToolFailure(toolName, result);
  if (classified) return classified.message;
  return undefined;
}

function callWithSignal<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("设备操作已取消。"));
      return;
    }
    const timer = setTimeout(() => reject(new Error("设备操作超时。")), timeoutMs);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("设备操作已取消。"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

async function invokeDeviceTool(
  session: McpSession,
  tool: McpTool,
  args: Record<string, unknown>,
  timeoutMs = 15_000,
  signal?: AbortSignal,
): Promise<{ ok: boolean; raw?: unknown; error?: string }> {
  try {
    const raw = await callWithSignal(
      session.client.callTool(tool, args, session.mode, session.protocolVersion),
      timeoutMs,
      signal,
    );
    const err = extractToolError(tool.name, raw);
    if (err) return { ok: false, raw, error: err };
    return { ok: true, raw };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "设备工具调用失败。",
    };
  }
}

export function getScreenBounds(snapshot?: UiSnapshot | null): { width: number; height: number } {
  const width = snapshot?.screen?.width && snapshot.screen.width > 0 ? snapshot.screen.width : 1080;
  const height =
    snapshot?.screen?.height && snapshot.screen.height > 0 ? snapshot.screen.height : 2400;
  return { width, height };
}

export function resolveDevicePoint(options: {
  node?: UiNode | null;
  snapshot?: UiSnapshot | null;
  ratioPoint?: [number, number];
}): { x: number; y: number } | null {
  const { node, snapshot, ratioPoint } = options;
  if (node) {
    const { left, top, right, bottom } = node.bounds;
    if (right > left && bottom > top) {
      return {
        x: Math.max(0, Math.round((left + right) / 2)),
        y: Math.max(0, Math.round((top + bottom) / 2)),
      };
    }
    if (node.center[0] > 0 || node.center[1] > 0) {
      return {
        x: Math.max(0, Math.round(node.center[0])),
        y: Math.max(0, Math.round(node.center[1])),
      };
    }
  }
  if (ratioPoint) {
    const { width, height } = getScreenBounds(snapshot);
    return {
      x: Math.max(0, Math.round(ratioPoint[0] * width)),
      y: Math.max(0, Math.round(ratioPoint[1] * height)),
    };
  }
  return null;
}

/** Build an AutoJs6 MCP-compatible selector object for a UiNode. */
export function nodeToMcpSelector(
  node: UiNode,
  allNodes: UiNode[] = [],
): Record<string, string | number | boolean> {
  const candidates = proposeSelectors(node, allNodes);
  for (const candidate of candidates) {
    if (!candidate.spec.length) continue;
    const valid = candidate.spec.every((cond) => ALLOWED_MCP_SELECTOR_KEYS.has(cond.key));
    if (!valid) continue;
    const out: Record<string, string | number | boolean> = {};
    for (const cond of candidate.spec) {
      out[cond.key] = cond.value;
    }
    return out;
  }

  if (node.id.trim()) return { id: node.id.trim() };
  if (node.text.trim()) return { text: node.text.trim() };
  if (node.desc.trim()) return { desc: node.desc.trim() };
  if (node.className.trim()) {
    return {
      className: node.className.trim(),
      ...(node.depth >= 0 ? { depth: node.depth } : {}),
    };
  }
  return {};
}

export function buildSwipeCoordinates(
  dir: SwipeDirection,
  screen: { width: number; height: number },
  span: SwipeSpan = "step",
): { x1: number; y1: number; x2: number; y2: number; durationMs: number } {
  const w = screen.width > 0 ? screen.width : 1080;
  const h = screen.height > 0 ? screen.height : 2400;
  if (span === "half") {
    switch (dir) {
      case "up":
        return {
          x1: Math.round(w * 0.5),
          y1: Math.round(h * 0.72),
          x2: Math.round(w * 0.5),
          y2: Math.round(h * 0.28),
          durationMs: 500,
        };
      case "down":
        return {
          x1: Math.round(w * 0.5),
          y1: Math.round(h * 0.28),
          x2: Math.round(w * 0.5),
          y2: Math.round(h * 0.72),
          durationMs: 500,
        };
      case "left":
        return {
          x1: Math.round(w * 0.82),
          y1: Math.round(h * 0.5),
          x2: Math.round(w * 0.18),
          y2: Math.round(h * 0.5),
          durationMs: 450,
        };
      case "right":
        return {
          x1: Math.round(w * 0.18),
          y1: Math.round(h * 0.5),
          x2: Math.round(w * 0.82),
          y2: Math.round(h * 0.5),
          durationMs: 450,
        };
    }
  }
  switch (dir) {
    case "up":
      return {
        x1: Math.round(w * 0.5),
        y1: Math.round(h * 0.62),
        x2: Math.round(w * 0.5),
        y2: Math.round(h * 0.38),
        durationMs: 420,
      };
    case "down":
      return {
        x1: Math.round(w * 0.5),
        y1: Math.round(h * 0.38),
        x2: Math.round(w * 0.5),
        y2: Math.round(h * 0.62),
        durationMs: 420,
      };
    case "left":
      return {
        x1: Math.round(w * 0.72),
        y1: Math.round(h * 0.5),
        x2: Math.round(w * 0.28),
        y2: Math.round(h * 0.5),
        durationMs: 380,
      };
    case "right":
      return {
        x1: Math.round(w * 0.28),
        y1: Math.round(h * 0.5),
        x2: Math.round(w * 0.72),
        y2: Math.round(h * 0.5),
        durationMs: 380,
      };
  }
}

export function sanitizeDeviceScriptPath(filename: string): string {
  const cleaned = filename
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .join("/");
  const base = cleaned || "autojs-script.js";
  return base.toLowerCase().endsWith(".js") ? base : `${base}.js`;
}

export async function saveScriptToDevice(
  session: McpSession,
  filename: string,
  code: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<SaveScriptResult> {
  const path = sanitizeDeviceScriptPath(filename);
  const tool = findToolByName(session.tools, "files_write");
  if (!tool) {
    return {
      ok: false,
      path,
      message: "当前设备 MCP Bridge 未提供 files_write 工具，无法直接保存到手机。",
    };
  }
  const res = await invokeDeviceTool(
    session,
    tool,
    {
      path,
      content: code,
      createDirs: true,
      overwrite: true,
    },
    options.timeoutMs ?? 15_000,
    options.signal,
  );
  if (!res.ok) {
    return {
      ok: false,
      path,
      raw: res.raw,
      message: res.error || "写入手机 AutoJs6 工作目录失败。",
    };
  }
  return {
    ok: true,
    path,
    raw: res.raw,
    message: `已保存到手机 AutoJs6 工作目录：${path}`,
  };
}

export async function checkSelectorMatches(
  session: McpSession,
  selector: Record<string, string | number | boolean>,
  options: { limit?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<SelectorCheckResult> {
  const entries = Object.entries(selector).filter(
    ([key, val]) => ALLOWED_MCP_SELECTOR_KEYS.has(key) && val !== undefined && val !== "",
  );
  const cleanSelector = Object.fromEntries(entries);
  if (entries.length === 0) {
    return { count: null, unique: false, selector: cleanSelector };
  }

  const findTool = findToolByName(session.tools, "ui_find");
  if (!findTool) {
    return { count: null, unique: false, selector: cleanSelector };
  }

  const findRes = await invokeDeviceTool(
    session,
    findTool,
    { selector: cleanSelector, limit: options.limit ?? 20 },
    options.timeoutMs ?? 8_000,
    options.signal,
  );

  let count: number | null = null;
  if (findRes.ok) {
    const payload = unwrapMcpPayload(findRes.raw);
    if (isRecord(payload)) {
      if (typeof payload.count === "number") count = payload.count;
      else if (Array.isArray(payload.nodes)) count = payload.nodes.length;
    }
  }

  let explanation: string | undefined;
  if (count === 0) {
    const explainTool = findToolByName(session.tools, "ui_explain_selector");
    if (explainTool) {
      const explainRes = await invokeDeviceTool(
        session,
        explainTool,
        { selector: cleanSelector },
        options.timeoutMs ?? 8_000,
        options.signal,
      );
      if (explainRes.ok) {
        const text = parseToolResultText(explainRes.raw);
        const payload = unwrapMcpPayload(explainRes.raw);
        if (isRecord(payload) && typeof payload.reason === "string") {
          explanation = payload.reason;
        } else if (isRecord(payload) && typeof payload.explanation === "string") {
          explanation = payload.explanation;
        } else if (text) {
          explanation = text.slice(0, 140);
        }
      }
    }
  }

  return {
    count,
    unique: count === 1,
    ...(explanation ? { explanation } : {}),
    selector: cleanSelector,
  };
}

export async function executeTapActionOnDevice(
  session: McpSession,
  action: DeviceTapAction,
  options: ExecuteTapActionOptions = {},
): Promise<DeviceActionExecutionResult> {
  const {
    node = null,
    snapshot = null,
    ratioPoint,
    inputText = "",
    waitSec = 2,
    swipeDir = "up",
    swipeSpan = "step",
    gestureDir = "right",
    packageName,
    appName,
    hostPackage,
    timeoutMs = 15_000,
    signal,
  } = options;

  const allNodes = snapshot?.nodes ?? [];
  const screen = getScreenBounds(snapshot);

  if (action === "anchor") {
    return {
      ok: true,
      skipped: true,
      message: "已在本地设为返回锚点。",
    };
  }

  if (action === "waitSec" || action === "waitCountdown") {
    return {
      ok: true,
      skipped: true,
      message:
        action === "waitCountdown"
          ? "已录制等待倒计时步骤（真机试跑时生效）。"
          : "已录制等待步骤（真机试跑时生效）。",
    };
  }

  if (action === "safeBack") {
    const tool = findToolByName(session.tools, "ui_press_key");
    if (!tool) return { ok: false, message: "设备未提供 ui_press_key 工具。" };
    const res = await invokeDeviceTool(session, tool, { key: "back" }, timeoutMs, signal);
    return {
      ok: res.ok,
      toolName: tool.name,
      raw: res.raw,
      message: res.ok ? "已在真机执行返回键。" : res.error || "真机返回失败。",
    };
  }

  if (action === "launchApp") {
    const tool = findToolByName(session.tools, "app_launch");
    if (!tool) return { ok: false, message: "设备未提供 app_launch 工具。" };
    const pkg = (packageName || node?.packageName || snapshot?.window?.packageName || "").trim();
    const label = (appName || "").trim();
    if (!pkg && !label) {
      return { ok: false, message: "缺少目标 App 包名或应用名称。" };
    }
    const args: Record<string, unknown> = pkg ? { packageName: pkg } : { appName: label };
    const res = await invokeDeviceTool(session, tool, args, timeoutMs, signal);
    return {
      ok: res.ok,
      toolName: tool.name,
      raw: res.raw,
      message: res.ok
        ? `已在真机启动 ${pkg || label}。`
        : res.error || `启动 ${pkg || label} 失败。`,
    };
  }

  if (action === "waitForElement") {
    const tool = findToolByName(session.tools, "ui_wait_for");
    if (!tool) return { ok: false, message: "设备未提供 ui_wait_for 工具。" };
    if (!node) return { ok: false, message: "等待控件需要先选中一个界面节点。" };
    const selector = nodeToMcpSelector(node, allNodes);
    if (Object.keys(selector).length === 0) {
      return { ok: false, message: "所选控件缺少可用于等待的 id/text/desc 属性。" };
    }
    const waitMs = Math.max(100, Math.min(120_000, Math.round((waitSec || 5) * 1000)));
    const res = await invokeDeviceTool(
      session,
      tool,
      { selector, state: "appear", timeoutMs: waitMs },
      Math.max(timeoutMs, waitMs + 3_000),
      signal,
    );
    return {
      ok: res.ok,
      toolName: tool.name,
      raw: res.raw,
      message: res.ok ? "目标控件已在真机出现。" : res.error || "等待控件超时。",
    };
  }

  if (action === "swipeDir" || action === "browse") {
    const tool = findToolByName(session.tools, "ui_swipe");
    if (!tool) return { ok: false, message: "设备未提供 ui_swipe 工具。" };
    const effectiveSpan: SwipeSpan = action === "browse" ? "step" : swipeSpan;
    const coords = buildSwipeCoordinates(
      action === "browse" ? "up" : swipeDir,
      screen,
      effectiveSpan,
    );
    const res = await invokeDeviceTool(session, tool, coords, timeoutMs, signal);
    return {
      ok: res.ok,
      toolName: tool.name,
      raw: res.raw,
      message: res.ok
        ? `已在真机执行${action === "browse" ? "慢滑浏览" : `滑动 (${swipeDir})`}。`
        : res.error || "真机滑动失败。",
    };
  }

  if (action === "crossReturn") {
    const swipeTool = findToolByName(session.tools, "ui_swipe");
    if (swipeTool) {
      const y = Math.round(screen.height * 0.985);
      const x1 =
        gestureDir === "left" ? Math.round(screen.width * 0.82) : Math.round(screen.width * 0.18);
      const x2 =
        gestureDir === "left" ? Math.round(screen.width * 0.18) : Math.round(screen.width * 0.82);
      const res = await invokeDeviceTool(
        session,
        swipeTool,
        { x1, y1: y, x2, y2: y, durationMs: 260 },
        timeoutMs,
        signal,
      );
      if (res.ok) {
        return {
          ok: true,
          toolName: swipeTool.name,
          raw: res.raw,
          message: "已在真机底部手势条横滑切回。",
        };
      }
    }
    const launchTool = findToolByName(session.tools, "app_launch");
    if (launchTool && hostPackage?.trim()) {
      const res = await invokeDeviceTool(
        session,
        launchTool,
        { packageName: hostPackage.trim() },
        timeoutMs,
        signal,
      );
      return {
        ok: res.ok,
        toolName: launchTool.name,
        raw: res.raw,
        message: res.ok ? `已切回 ${hostPackage}。` : res.error || "切回原 App 失败。",
      };
    }
    return { ok: false, message: "设备未提供 ui_swipe 或可用 hostPackage。" };
  }

  if (action === "inputText") {
    const setTextTool = findToolByName(session.tools, "ui_set_text");
    if (!setTextTool) return { ok: false, message: "设备未提供 ui_set_text 工具。" };
    const text = inputText.trim() || "示例文字";

    if (node?.editable) {
      const selector = nodeToMcpSelector(node, allNodes);
      const args: Record<string, unknown> = node.ref
        ? { nodeRef: node.ref, text }
        : Object.keys(selector).length > 0
          ? { selector, text }
          : { text };
      const res = await invokeDeviceTool(session, setTextTool, args, timeoutMs, signal);
      if (res.ok) {
        return {
          ok: true,
          toolName: setTextTool.name,
          raw: res.raw,
          message: `已填入「${text}」。`,
        };
      }
    }

    // 非 Editable 控件或 nodeRef 不可用时，先点一次坐标聚焦，再向当前焦点输入框写入。
    const point = resolveDevicePoint({ node, snapshot, ratioPoint });
    const clickTool = findToolByName(session.tools, "ui_click");
    if (point && clickTool) {
      await invokeDeviceTool(session, clickTool, point, timeoutMs, signal);
    }
    const res = await invokeDeviceTool(session, setTextTool, { text }, timeoutMs, signal);
    return {
      ok: res.ok,
      toolName: setTextTool.name,
      raw: res.raw,
      message: res.ok ? `已在真机输入「${text}」。` : res.error || "真机输入文字失败。",
    };
  }

  const WEBVIEW_CLASS_RE = /WebView|X5WebView/i;

  function isInsideWebView(node: UiNode, allNodes: UiNode[]): boolean {
    if (WEBVIEW_CLASS_RE.test(node.className)) return true;
    let p = node.parentIndex;
    const seen = new Set<number>([node.index]);
    for (let i = 0; i < 16 && p >= 0 && p < allNodes.length; i++) {
      if (seen.has(p)) break;
      seen.add(p);
      const anc = allNodes[p];
      if (WEBVIEW_CLASS_RE.test(anc.className)) return true;
      p = anc.parentIndex;
    }
    return false;
  }

  // click / ocrClick
  const clickTool = findToolByName(session.tools, "ui_click");
  if (!clickTool) return { ok: false, message: "设备未提供 ui_click 工具。" };

  const resolvedClick =
    action === "click" && node ? resolveEffectiveClickTarget(node, allNodes) : null;
  const clickNode = resolvedClick?.target ?? node;
  const rowAnchor = resolvedClick?.anchorText ?? "";
  const point = resolveDevicePoint({ node: clickNode, snapshot, ratioPoint });
  const nodeLabel = clickNode
    ? clickNode.text.trim() ||
      clickNode.desc.trim() ||
      shortId(clickNode.id.trim()) ||
      formatNodeSemanticLabel(clickNode, allNodes)
    : "";
  const displayTarget =
    rowAnchor && nodeLabel && rowAnchor !== nodeLabel
      ? `${rowAnchor} · ${nodeLabel}`
      : nodeLabel || "控件";
  const inWebView = clickNode ? isInsideWebView(clickNode, allNodes) : false;

  // WebView/H5 控件与非唯一父容器必须走物理手势坐标点击，否则 Android 无障碍 node.click() 经常静默失效。
  if (action === "click" && clickNode?.clickable && !inWebView) {
    const hasOwnSemantic = Boolean(
      clickNode.text.trim() || clickNode.desc.trim() || clickNode.id.trim(),
    );
    const uniqueSemantic = proposeSelectors(clickNode, allNodes).find(
      (cand) =>
        cand.strategy !== "bounds" &&
        cand.strategy !== "structure" &&
        cand.localCount === 1 &&
        cand.spec.length > 0 &&
        cand.spec.every((cond) => ALLOWED_MCP_SELECTOR_KEYS.has(cond.key)),
    );
    let primaryArgs: Record<string, unknown> | null = null;
    if (clickNode.ref && hasOwnSemantic && (uniqueSemantic || allNodes.length <= 1)) {
      primaryArgs = { nodeRef: clickNode.ref };
    } else if (uniqueSemantic) {
      const sel: Record<string, string | number | boolean> = {};
      for (const cond of uniqueSemantic.spec) sel[cond.key] = cond.value;
      primaryArgs = { selector: sel };
    }
    if (primaryArgs) {
      const res = await invokeDeviceTool(session, clickTool, primaryArgs, timeoutMs, signal);
      if (res.ok) {
        return {
          ok: true,
          toolName: clickTool.name,
          raw: res.raw,
          message: `已在真机点击「${displayTarget}」。`,
        };
      }
    }
  }

  if (!point) {
    return { ok: false, message: "缺少可点击的控件或屏幕坐标。" };
  }
  const res = await invokeDeviceTool(session, clickTool, point, timeoutMs, signal);
  return {
    ok: res.ok,
    toolName: clickTool.name,
    raw: res.raw,
    message: res.ok
      ? `已在真机坐标点击${nodeLabel || rowAnchor ? `「${displayTarget}」` : ""} (${point.x}, ${point.y})。`
      : res.error || "真机点击失败。",
  };
}
