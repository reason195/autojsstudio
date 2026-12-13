import { describe, expect, it, vi } from "vitest";
import type { McpTool } from "../lib/mcp/client";
import {
  buildSwipeCoordinates,
  checkSelectorMatches,
  executeTapActionOnDevice,
  nodeToMcpSelector,
  sanitizeDeviceScriptPath,
  saveScriptToDevice,
} from "../lib/mcp/device-actions";
import type { McpSession } from "../lib/mcp/session";
import type { UiNode, UiSnapshot } from "../lib/mcp/ui-tree";

const tool = (name: string): McpTool => ({
  name,
  inputSchema: { type: "object", properties: {} },
});

function makeNode(overrides: Partial<UiNode> = {}): UiNode {
  return {
    key: "1",
    index: 1,
    parentIndex: 0,
    depth: 2,
    indexInParent: 0,
    childCount: 0,
    className: "android.widget.Button",
    packageName: "com.jingdong.app.mall",
    text: "立即签到",
    desc: "",
    id: "com.jingdong.app.mall:id/sign_btn",
    bounds: { left: 100, top: 400, right: 980, bottom: 600 },
    center: [540, 500],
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
    window: { packageName: "com.jingdong.app.mall" },
    screen: { width: 1080, height: 2400 },
    source: "ui_dump",
    truncated: false,
    capturedAt: Date.now(),
    signature: "sig-1",
  };
}

function makeSession(
  toolNames: string[],
  impl: (name: string, args: Record<string, unknown>) => unknown,
): { session: McpSession; calls: { name: string; args: Record<string, unknown> }[] } {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const callTool = vi.fn(async (t: McpTool, args: Record<string, unknown>) => {
    calls.push({ name: t.name, args });
    return impl(t.name, args);
  });
  return {
    calls,
    session: {
      client: { callTool } as unknown as McpSession["client"],
      tools: toolNames.map(tool),
      mode: "legacy",
      protocolVersion: "2025-11-25",
      endpoint: "http://192.168.1.6:9637/mcp",
    },
  };
}

describe("device-actions", () => {
  it("builds MCP-safe selectors without unsupported keys like indexInParent", () => {
    const bareNode = makeNode({
      id: "",
      text: "",
      desc: "",
      className: "android.widget.FrameLayout",
      depth: 3,
      indexInParent: 2,
    });
    const selector = nodeToMcpSelector(bareNode, [bareNode]);
    expect(selector).toMatchObject({ className: "android.widget.FrameLayout", depth: 3 });
    expect(selector).not.toHaveProperty("indexInParent");
  });

  it("executes click via nodeRef / selector / bounds fallback", async () => {
    const clickableWithRef = makeNode({ ref: "#12" });
    const snap = makeSnapshot([clickableWithRef]);
    const { session, calls } = makeSession(["ui_click"], () => ({
      structuredContent: { ok: true },
    }));

    const r1 = await executeTapActionOnDevice(session, "click", {
      node: clickableWithRef,
      snapshot: snap,
    });
    expect(r1.ok).toBe(true);
    expect(calls[0]).toEqual({ name: "ui_click", args: { nodeRef: "#12" } });

    const nonClickable = makeNode({ clickable: false, ref: "#13" });
    const r2 = await executeTapActionOnDevice(session, "click", {
      node: nonClickable,
      snapshot: snap,
    });
    expect(r2.ok).toBe(true);
    expect(calls[1]).toEqual({ name: "ui_click", args: { x: 540, y: 500 } });

    const r3 = await executeTapActionOnDevice(session, "ocrClick", {
      snapshot: snap,
      ratioPoint: [0.5, 0.25],
    });
    expect(r3.ok).toBe(true);
    expect(calls[2]).toEqual({ name: "ui_click", args: { x: 540, y: 600 } });
  });

  it("supports ui_set_text for both editable and non-editable nodes", async () => {
    const editableNode = makeNode({ editable: true, id: "com.x:id/input", text: "" });
    const nonEditableNode = makeNode({ editable: false, id: "", text: "搜索商品" });
    const snap = makeSnapshot([editableNode, nonEditableNode]);
    const { session, calls } = makeSession(["ui_click", "ui_set_text"], () => ({
      structuredContent: { ok: true },
    }));

    const r1 = await executeTapActionOnDevice(session, "inputText", {
      node: editableNode,
      snapshot: snap,
      inputText: "耳机",
    });
    expect(r1.ok).toBe(true);
    expect(calls[0]).toEqual({
      name: "ui_set_text",
      args: { selector: { id: "com.x:id/input" }, text: "耳机" },
    });

    const r2 = await executeTapActionOnDevice(session, "inputText", {
      node: nonEditableNode,
      snapshot: snap,
      inputText: "手机",
    });
    expect(r2.ok).toBe(true);
    expect(calls[1]).toEqual({ name: "ui_click", args: { x: 540, y: 500 } });
    expect(calls[2]).toEqual({ name: "ui_set_text", args: { text: "手机" } });
  });

  it("executes swipeDir, safeBack, waitForElement, launchApp, and crossReturn", async () => {
    const node = makeNode();
    const snap = makeSnapshot([node]);
    const { session, calls } = makeSession(
      ["ui_swipe", "ui_press_key", "ui_wait_for", "app_launch"],
      () => ({ structuredContent: { ok: true } }),
    );

    expect(buildSwipeCoordinates("up", { width: 1080, height: 2400 })).toMatchObject({
      x1: 540,
      y1: 1488,
      x2: 540,
      y2: 912,
    });
    expect(buildSwipeCoordinates("up", { width: 1080, height: 2400 }, "half")).toMatchObject({
      x1: 540,
      y1: 1728,
      x2: 540,
      y2: 672,
    });

    await executeTapActionOnDevice(session, "swipeDir", { snapshot: snap, swipeDir: "left" });
    await executeTapActionOnDevice(session, "safeBack", { snapshot: snap });
    await executeTapActionOnDevice(session, "waitForElement", {
      node,
      snapshot: snap,
      waitSec: 4,
    });
    await executeTapActionOnDevice(session, "launchApp", {
      snapshot: snap,
      packageName: "com.jingdong.app.mall",
    });
    await executeTapActionOnDevice(session, "crossReturn", {
      snapshot: snap,
      gestureDir: "right",
    });

    expect(calls.map((c) => c.name)).toEqual([
      "ui_swipe",
      "ui_press_key",
      "ui_wait_for",
      "app_launch",
      "ui_swipe",
    ]);
    expect(calls[1].args).toEqual({ key: "back" });
    expect(calls[2].args).toMatchObject({ state: "appear", timeoutMs: 4000 });
    expect(calls[3].args).toEqual({ packageName: "com.jingdong.app.mall" });
  });

  it("checks selector uniqueness via ui_find and explains zero-match via ui_explain_selector", async () => {
    const { session } = makeSession(["ui_find", "ui_explain_selector"], (name, args) => {
      if (name === "ui_find") {
        const sel = args.selector as Record<string, unknown>;
        if (sel.text === "唯一") return { structuredContent: { count: 1 } };
        if (sel.text === "重复") return { structuredContent: { count: 3 } };
        return { structuredContent: { count: 0 } };
      }
      return { structuredContent: { reason: "当前窗口不存在 text=消失" } };
    });

    const uniqueRes = await checkSelectorMatches(session, { text: "唯一" });
    expect(uniqueRes).toEqual({ count: 1, unique: true, selector: { text: "唯一" } });

    const multiRes = await checkSelectorMatches(session, { text: "重复" });
    expect(multiRes).toEqual({ count: 3, unique: false, selector: { text: "重复" } });

    const zeroRes = await checkSelectorMatches(session, { text: "消失" });
    expect(zeroRes).toEqual({
      count: 0,
      unique: false,
      explanation: "当前窗口不存在 text=消失",
      selector: { text: "消失" },
    });
  });

  it("sanitizes filename and writes script to device via files_write", async () => {
    expect(sanitizeDeviceScriptPath("../evil/jd_flow")).toBe("evil/jd_flow.js");
    expect(sanitizeDeviceScriptPath("/jd-sign.js")).toBe("jd-sign.js");

    const { session, calls } = makeSession(["files_write"], () => ({
      structuredContent: { ok: true },
    }));
    const res = await saveScriptToDevice(session, "../jd-task", 'toast("ok");');
    expect(res.ok).toBe(true);
    expect(res.path).toBe("jd-task.js");
    expect(calls[0]).toEqual({
      name: "files_write",
      args: {
        path: "jd-task.js",
        content: 'toast("ok");',
        createDirs: true,
        overwrite: true,
      },
    });

    const noTool = makeSession([], () => ({})).session;
    const fail = await saveScriptToDevice(noTool, "a.js", "1");
    expect(fail.ok).toBe(false);
  });

  it("uses ~24% step stride by default and ~44% for half-screen swipe, and skips waitSec/waitCountdown on live sync", async () => {
    const stepUp = buildSwipeCoordinates("up", { width: 1080, height: 2400 });
    expect(stepUp.y1 - stepUp.y2).toBe(Math.round(2400 * 0.62) - Math.round(2400 * 0.38));

    const halfUp = buildSwipeCoordinates("up", { width: 1080, height: 2400 }, "half");
    expect(halfUp.y1 - halfUp.y2).toBe(Math.round(2400 * 0.72) - Math.round(2400 * 0.28));

    const snap = makeSnapshot([makeNode()]);
    const { session, calls } = makeSession(["ui_swipe"], () => ({
      structuredContent: { ok: true },
    }));

    await executeTapActionOnDevice(session, "swipeDir", {
      snapshot: snap,
      swipeDir: "up",
      swipeSpan: "half",
    });
    expect(calls[0].args).toMatchObject({
      y1: Math.round(2400 * 0.72),
      y2: Math.round(2400 * 0.28),
    });

    const waitRes = await executeTapActionOnDevice(session, "waitSec", { waitSec: 5 });
    const cdRes = await executeTapActionOnDevice(session, "waitCountdown", { waitSec: 15 });
    expect(waitRes.skipped).toBe(true);
    expect(cdRes.skipped).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("uses exact bounds-center coordinates for unlabeled clickable containers or ambiguous duplicate buttons", async () => {
    const blankCard = makeNode({
      index: 0,
      parentIndex: -1,
      text: "",
      desc: "",
      id: "",
      className: "android.view.View",
      clickable: true,
      ref: "#card-blank",
      bounds: { left: 28, top: 2736, right: 1412, bottom: 3000 },
      center: [720, 2868],
    });
    const dupBtn1 = makeNode({
      index: 1,
      parentIndex: -1,
      text: "去看看",
      desc: "",
      id: "",
      clickable: true,
      ref: "#go-1",
      bounds: { left: 800, top: 1500, right: 1020, bottom: 1580 },
      center: [910, 1540],
    });
    const dupBtn2 = makeNode({
      index: 2,
      parentIndex: -1,
      text: "去看看",
      desc: "",
      id: "",
      clickable: true,
      ref: "#go-2",
      bounds: { left: 800, top: 1900, right: 1020, bottom: 1980 },
      center: [910, 1940],
    });
    const snap = makeSnapshot([blankCard, dupBtn1, dupBtn2]);
    const { session, calls } = makeSession(["ui_click"], () => ({
      structuredContent: { ok: true },
    }));

    await executeTapActionOnDevice(session, "click", { node: blankCard, snapshot: snap });
    await executeTapActionOnDevice(session, "click", { node: dupBtn2, snapshot: snap });

    expect(calls[0]).toEqual({ name: "ui_click", args: { x: 720, y: 2868 } });
    expect(calls[1]).toEqual({ name: "ui_click", args: { x: 910, y: 1940 } });
  });

  it("forces coordinate ui_click inside WebView trees and redirects row cards to right-side action buttons", async () => {
    const webview = makeNode({
      index: 0,
      parentIndex: -1,
      depth: 10,
      text: "",
      desc: "",
      id: "",
      className: "android.webkit.WebView",
      clickable: false,
      bounds: { left: 0, top: 776, right: 1440, bottom: 3104 },
    });
    const rowCard = makeNode({
      index: 1,
      parentIndex: 0,
      depth: 11,
      text: "",
      desc: "",
      id: "",
      className: "android.view.View",
      clickable: true,
      ref: "#row-card",
      bounds: { left: 28, top: 2736, right: 1412, bottom: 3000 },
      center: [720, 2868],
    });
    const rowTitle = makeNode({
      index: 2,
      parentIndex: 1,
      depth: 12,
      text: "浏览惊喜好物(2/20)",
      desc: "",
      id: "",
      className: "android.widget.TextView",
      clickable: false,
      bounds: { left: 260, top: 2792, right: 1028, bottom: 2860 },
    });
    const rowBtn = makeNode({
      index: 3,
      parentIndex: 1,
      depth: 12,
      text: "去看看",
      desc: "",
      id: "",
      className: "android.widget.TextView",
      clickable: false,
      bounds: { left: 1156, top: 2836, right: 1308, bottom: 2900 },
      center: [1232, 2868],
    });
    const uniqueWebBtn = makeNode({
      index: 4,
      parentIndex: 0,
      depth: 11,
      text: "历史奖励",
      desc: "",
      id: "",
      className: "android.widget.TextView",
      clickable: true,
      ref: "#hist-tab",
      bounds: { left: 960, top: 1360, right: 1200, bottom: 1450 },
      center: [1080, 1405],
    });

    const snap = makeSnapshot([webview, rowCard, rowTitle, rowBtn, uniqueWebBtn]);
    const { session, calls } = makeSession(["ui_click"], () => ({
      structuredContent: { ok: true },
    }));

    const cardClick = await executeTapActionOnDevice(session, "click", {
      node: rowCard,
      snapshot: snap,
    });
    const webTabClick = await executeTapActionOnDevice(session, "click", {
      node: uniqueWebBtn,
      snapshot: snap,
    });

    expect(cardClick.ok).toBe(true);
    expect(cardClick.message).toContain("浏览惊喜好物");
    expect(calls[0]).toEqual({ name: "ui_click", args: { x: 1232, y: 2868 } });

    expect(webTabClick.ok).toBe(true);
    expect(calls[1]).toEqual({ name: "ui_click", args: { x: 1080, y: 1405 } });
  });
});
