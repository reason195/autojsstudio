import { describe, expect, it } from "vitest";

import { generateCode, generateCodeWithMap, offsetBlockLineRanges } from "../lib/autojs/codegen";
import { diagnoseScript } from "../lib/autojs/diagnose";
import { emptyPlugins } from "../lib/autojs/models";
import type { Project } from "../lib/autojs/models";
import type { UiNode, UiSnapshot } from "../lib/mcp/ui-tree";
import {
  buildHttpRequestBlock,
  buildTapBlock,
  computeNodeRatio,
  DEFAULT_STUDIO_GUARDS,
  describeBlockHuman,
  describeNodeRoleTag,
  detectLandingContext,
  formatNodeSemanticLabel,
  isTaskEntryNode,
  wrapScriptWithGuards,
  wrapScriptWithGuardsWithOffset,
} from "../lib/studio/tap-builder";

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
    id: "com.jingdong.app.mall:id/homeSignButton",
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
    window: { packageName: "com.jingdong.app.mall" },
    screen: { width: 1080, height: 2400 },
    source: "ui_dump",
    truncated: false,
    capturedAt: Date.now(),
    signature: "sig-1",
  };
}

describe("tap-builder", () => {
  it("computes normalized screen ratios for high-DPI adaptability", () => {
    const node = makeNode();
    expect(computeNodeRatio(node, { width: 1080, height: 2400 })).toEqual([0.5, 0.25]);
  });

  it("builds click block with __clickByBounds anti-false-click fallback", () => {
    const node = makeNode();
    const snap = makeSnapshot([node]);
    const block = buildTapBlock({ action: "click", node, snapshot: snap, waitSec: 2 });

    expect(block.type).toBe("rawJs");
    const code = String(block.params?.code ?? "");
    expect(code).toContain("__clickByBounds(__el)");
    expect(code).toContain("sleep(2000)");
    expect(describeBlockHuman({ id: "b1", ...block }).title).toContain("点击「立即签到」");
  });

  it("builds cross-app return block using bottom gesture bar swipe without launchPackage", () => {
    const block = buildTapBlock({
      action: "crossReturn",
      waitSec: 10,
      gestureDir: "right",
      hostPackage: "com.jingdong.app.mall",
      anchorExpr: "做任务领188京豆",
    });

    const code = String(block.params?.code ?? "");
    expect(code).toContain("__waitAndReturn(10");
    expect(code).not.toContain("launchPackage");

    const wrapped = wrapScriptWithGuards(code, DEFAULT_STUDIO_GUARDS);
    expect(wrapped).toContain("__swipeBottomBar");
    expect(wrapped).toContain("__ry(0.985)");
    expect(wrapped).toContain("gesture(260");
    expect(wrapped).toContain("currentPackage() !== hostPkg");
  });

  it("builds OCR + ratio fallback block for non-accessible image canvases", () => {
    const node = makeNode({ text: "砸金蛋", id: "" });
    const snap = makeSnapshot([node]);
    const block = buildTapBlock({ action: "ocrClick", node, snapshot: snap, waitSec: 1 });

    const code = String(block.params?.code ?? "");
    expect(code).toContain('__smartTapImage("砸金蛋", 0.5, 0.25)');
    expect(describeBlockHuman({ id: "b2", ...block }).tag).toBe("找字/坐标");
  });

  it("leaves plain scripts untouched when no studio helpers are referenced", () => {
    const plain = 'auto.waitFor();\ntoastLog("hi");';
    expect(wrapScriptWithGuards(plain, DEFAULT_STUDIO_GUARDS)).toBe(plain);
    expect(wrapScriptWithGuardsWithOffset(plain, DEFAULT_STUDIO_GUARDS)).toEqual({
      code: plain,
      lineOffset: 0,
    });
  });

  it("reports the injected helper offset so block ranges stay aligned with guarded code", () => {
    const node = makeNode();
    const project: Project = {
      id: "line-map",
      name: "行号映射",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [
        { id: "wait", type: "waitForAccessibility" },
        {
          id: "click",
          ...buildTapBlock({ action: "click", node, snapshot: makeSnapshot([node]) }),
        },
      ],
      modules: [],
    };

    const { code, blockRanges } = generateCodeWithMap(project);
    const wrapped = wrapScriptWithGuardsWithOffset(code, DEFAULT_STUDIO_GUARDS);
    expect(wrapped.lineOffset).toBeGreaterThan(0);
    expect(wrapped.lineOffset).toBe(wrapped.code.split("\n").length - code.split("\n").length);

    const shifted = offsetBlockLineRanges(blockRanges, wrapped.lineOffset);
    const line = wrapped.code.split("\n")[shifted.click.startLine - 1];
    expect(line).toContain("[TAP:click]");
    expect(
      diagnoseScript(wrapped.code, emptyPlugins).some((item) => item.code === "JS_PARSE_ERROR"),
    ).toBe(false);
  });

  it("aligns inputText value/text across tap-builder and codegen for id/desc/text/no-node", () => {
    const editNode = makeNode({
      className: "android.widget.EditText",
      id: "com.demo:id/search_input",
      text: "搜索商品",
      editable: true,
    });
    const block = buildTapBlock({
      action: "inputText",
      node: editNode,
      snapshot: makeSnapshot([editNode]),
      inputText: "无线耳机",
    });
    expect(block.type).toBe("inputText");
    expect(block.params?.value).toBe("无线耳机");
    expect(block.params?.text).toBe("无线耳机");
    expect(block.params?.id).toBe("search_input");
    expect(describeBlockHuman({ id: "in1", ...block }).title).toContain("无线耳机");

    const textOnlyNode = makeNode({ id: "", desc: "", text: "请输入关键词" });
    const textOnlyBlock = buildTapBlock({
      action: "inputText",
      node: textOnlyNode,
      snapshot: makeSnapshot([textOnlyNode]),
      inputText: "显示器",
    });
    expect(textOnlyBlock.params?.targetText).toBe("请输入关键词");
    expect(textOnlyBlock.params?.value).toBe("显示器");

    const noNodeBlock = buildTapBlock({ action: "inputText", inputText: "直接填入" });
    expect(noNodeBlock.params?.value).toBe("直接填入");

    const code = generateCode({
      id: "input-test",
      name: "input-test",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [
        { id: "s1", ...block },
        { id: "s2", ...textOnlyBlock },
        {
          id: "s3",
          type: "inputText",
          params: { desc: "密码框", value: "abc123", onMissing: "skip" },
        },
        { id: "s4", ...noNodeBlock },
      ],
      modules: [],
    });
    expect(code).toContain('id("search_input").findOne(3000)');
    expect(code).toContain('setText("无线耳机")');
    expect(code).toContain('text("请输入关键词").findOne(3000)');
    expect(code).toContain('setText("显示器")');
    expect(code).toContain('desc("密码框").findOne(3000)');
    expect(code).toContain('setText("abc123")');
    expect(code).toContain('setText("直接填入")');
  });

  it("emits runtime __anchorExpr and evaluates selector/plain anchors in __matchesAnchor", () => {
    const node = makeNode({ id: "com.demo:id/anchorBtn", text: "返回首页" });
    const anchorBlock = buildTapBlock({
      action: "anchor",
      node,
      snapshot: makeSnapshot([node]),
    });
    const safeBackBlock = buildTapBlock({ action: "safeBack", waitSec: 1 });
    const rawCode = generateCode({
      id: "anchor-test",
      name: "anchor-test",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [
        { id: "a1", ...anchorBlock },
        { id: "b1", ...safeBackBlock },
      ],
      modules: [],
    });
    const wrapped = wrapScriptWithGuards(rawCode, DEFAULT_STUDIO_GUARDS);
    expect(wrapped.startsWith('"use strict";')).toBe(true);
    expect(wrapped).toContain('var __anchorExpr = "id(\\"com.demo:id/anchorBtn\\")";');
    expect(wrapped).toContain("function __matchesAnchor");

    // Execute generated __matchesAnchor against mock AutoJs6 selector functions
    const makeSel = (parts: string[]) => {
      const api: Record<string, unknown> = {
        className: (v: string) => makeSel([...parts, `className:${v}`]),
        depth: (v: number) => makeSel([...parts, `depth:${v}`]),
        exists: () =>
          parts.join("|") === "id:com.demo:id/anchorBtn" ||
          parts.join("|") === "desc:任务中心" ||
          parts.join("|") === "text:签到|className:android.widget.Button" ||
          parts.join("|") === "textMatches:/做任务|领奖励/" ||
          parts.join("|") === "textContains:纯文本锚点",
      };
      return api;
    };
    const helperHeader = wrapped.split("function main()")[0];
    const evalAnchor = new Function(
      "device",
      "id",
      "desc",
      "text",
      "textContains",
      "textMatches",
      "descContains",
      "className",
      "depth",
      `${helperHeader}\nreturn __matchesAnchor;`,
    )(
      { width: 1080, height: 2400 },
      (v: string) => makeSel([`id:${v}`]),
      (v: string) => makeSel([`desc:${v}`]),
      (v: string) => makeSel([`text:${v}`]),
      (v: string) => makeSel([`textContains:${v}`]),
      (v: RegExp) => makeSel([`textMatches:${String(v)}`]),
      (v: string) => makeSel([`descContains:${v}`]),
      (v: string) => makeSel([`className:${v}`]),
      (v: number) => makeSel([`depth:${v}`]),
    ) as (expr: string) => boolean;

    expect(evalAnchor('id("com.demo:id/anchorBtn")')).toBe(true);
    expect(evalAnchor('desc("任务中心")')).toBe(true);
    expect(evalAnchor('text("签到").className("android.widget.Button")')).toBe(true);
    expect(evalAnchor("textMatches(/做任务|领奖励/)")).toBe(true);
    expect(evalAnchor("纯文本锚点")).toBe(true);
    expect(evalAnchor('id("com.demo:id/missing")')).toBe(false);
  });

  it("enforces guards.ratioCoords toggle for bounds/ratio fallback and OCR fallback", () => {
    const node = makeNode();
    const clickBlock = buildTapBlock({ action: "click", node, snapshot: makeSnapshot([node]) });
    const ocrBlock = buildTapBlock({ action: "ocrClick", node, snapshot: makeSnapshot([node]) });
    const rawCode = `${String(clickBlock.params?.code ?? "")}\n${String(ocrBlock.params?.code ?? "")}`;

    const disabledWrapped = wrapScriptWithGuards(rawCode, {
      ...DEFAULT_STUDIO_GUARDS,
      ratioCoords: false,
    });
    expect(disabledWrapped).toContain("var __RATIO_COORDS_ENABLED = false;");

    const clicks: [number, number][] = [];
    const nodeClicks: string[] = [];
    const headerDisabled = disabledWrapped.split("// [TAP:click]")[0];
    const runnerDisabled = new Function(
      "device",
      "click",
      "textMatches",
      "textContains",
      "descContains",
      "sleep",
      "toastLog",
      "swipe",
      "gesture",
      "back",
      "currentPackage",
      `${headerDisabled}\nreturn { __clickByBounds: __clickByBounds, __clickRatioFallback: __clickRatioFallback, __smartTapImage: __smartTapImage };`,
    )(
      { width: 1080, height: 2400 },
      (x: number, y: number) => clicks.push([x, y]),
      () => ({ exists: () => false, findOnce: () => null }),
      () => ({ exists: () => false }),
      () => ({ exists: () => false }),
      () => {},
      () => {},
      () => {},
      () => {},
      () => {},
      () => "com.example.app",
    ) as {
      __clickByBounds: (n: unknown) => boolean;
      __clickRatioFallback: (x: number, y: number) => boolean;
      __smartTapImage: (kw: string, x: number, y: number) => boolean;
    };

    // With ratioCoords=false: uses node.click(), NEVER coordinate click()
    expect(
      runnerDisabled.__clickByBounds({
        className: () => "android.widget.Button",
        clickable: () => true,
        bounds: () => ({
          centerX: () => 540,
          centerY: () => 600,
          width: () => 100,
          height: () => 50,
        }),
        click: () => {
          nodeClicks.push("node.click");
          return true;
        },
        parent: () => null,
      }),
    ).toBe(true);
    expect(nodeClicks).toEqual(["node.click"]);
    expect(clicks).toEqual([]);
    expect(runnerDisabled.__clickRatioFallback(0.5, 0.5)).toBe(false);
    expect(runnerDisabled.__smartTapImage("找不着", 0.5, 0.5)).toBe(false);
    expect(clicks).toEqual([]);

    // With ratioCoords=true: native clickable prefers node.click(); WebView or non-clickable uses safe-area bounds center click
    const enabledWrapped = wrapScriptWithGuards(rawCode, {
      ...DEFAULT_STUDIO_GUARDS,
      ratioCoords: true,
    });
    expect(enabledWrapped).not.toMatch(/var __INITIAL_HOST_PKG = .*currentPackage/);
    expect(enabledWrapped).toContain("function __getInitialHostPkg()");
    const headerEnabled = enabledWrapped.split("// [TAP:click]")[0];
    const enabledClicks: [number, number][] = [];
    const nativeNodeClicks: string[] = [];
    const runnerEnabled = new Function(
      "device",
      "click",
      "textMatches",
      "textContains",
      "descContains",
      "sleep",
      "toastLog",
      "swipe",
      "gesture",
      "back",
      "currentPackage",
      `${headerEnabled}\nreturn { __clickByBounds: __clickByBounds, __clickRatioFallback: __clickRatioFallback };`,
    )(
      { width: 1080, height: 2400 },
      (x: number, y: number) => enabledClicks.push([x, y]),
      () => ({ exists: () => false, findOnce: () => null }),
      () => ({ exists: () => false }),
      () => ({ exists: () => false }),
      () => {},
      () => {},
      () => {},
      () => {},
      () => {},
      () => "com.example.app",
    ) as {
      __clickByBounds: (n: unknown) => boolean;
      __clickRatioFallback: (x: number, y: number) => boolean;
    };

    // ratioCoords enabled: safe-area bounds prioritize coordinate click(cx, cy) over node.click()
    expect(
      runnerEnabled.__clickByBounds({
        className: () => "android.widget.Button",
        clickable: () => true,
        bounds: () => ({
          centerX: () => 540,
          centerY: () => 600,
          width: () => 100,
          height: () => 50,
        }),
        click: () => {
          nativeNodeClicks.push("native.click");
          return true;
        },
      }),
    ).toBe(true);
    expect(nativeNodeClicks).toEqual([]);
    expect(enabledClicks).toEqual([[540, 600]]);

    // WebView node uses safe-area bounds center click
    expect(
      runnerEnabled.__clickByBounds({
        className: () => "android.webkit.WebView",
        clickable: () => true,
        bounds: () => ({
          centerX: () => 540,
          centerY: () => 600,
          width: () => 100,
          height: () => 50,
        }),
        click: () => true,
      }),
    ).toBe(true);
    expect(enabledClicks).toEqual([
      [540, 600],
      [540, 600],
    ]);

    // Out-of-safe-area bounds (e.g. status bar y=20) on native Button are skipped in favor of node.click()
    expect(
      runnerEnabled.__clickByBounds({
        className: () => "android.widget.Button",
        clickable: () => true,
        bounds: () => ({
          centerX: () => 540,
          centerY: () => 20,
          width: () => 100,
          height: () => 40,
        }),
        click: () => {
          nativeNodeClicks.push("fallback.click");
          return true;
        },
      }),
    ).toBe(true);
    expect(nativeNodeClicks).toEqual(["fallback.click"]);
    expect(enabledClicks).toEqual([
      [540, 600],
      [540, 600],
    ]);

    expect(runnerEnabled.__clickRatioFallback(0.5, 0.25)).toBe(true);
    expect(enabledClicks).toEqual([
      [540, 600],
      [540, 600],
      [540, 600],
    ]);
  });

  it("generalizes browse keywords and hostPackage while keeping JD/ecommerce compatibility", () => {
    const genericSnap: UiSnapshot = {
      ...makeSnapshot([]),
      window: { packageName: "com.example.news" },
    };
    const genericBrowse = buildTapBlock({ action: "browse", snapshot: genericSnap, waitSec: 12 });
    const genericCode = String(genericBrowse.params?.code ?? "");
    expect(genericCode).not.toContain("+1京豆");
    expect(genericCode).toContain("已完成");

    const customBrowse = buildTapBlock({
      action: "browse",
      snapshot: genericSnap,
      stopKeywords: ["任务已达标", "领奖成功"],
    });
    expect(String(customBrowse.params?.code ?? "")).toContain("任务已达标");

    const jdBrowse = buildTapBlock({
      action: "browse",
      snapshot: makeSnapshot([]),
    });
    expect(String(jdBrowse.params?.code ?? "")).toContain("+1京豆");

    const genericCross = buildTapBlock({
      action: "crossReturn",
      snapshot: genericSnap,
      waitSec: 8,
    });
    expect(String(genericCross.params?.code ?? "")).toContain("com.example.news");
    expect(String(genericCross.params?.code ?? "")).not.toContain("com.jingdong.app.mall");
  });

  it("builds launchApp, waitForElement, swipeDir, and sanitized http.request blocks", () => {
    const snap = makeSnapshot([makeNode()]);
    const launch = buildTapBlock({ action: "launchApp", snapshot: snap, waitSec: 2 });
    expect(launch.type).toBe("launchApp");
    expect(launch.params?.packageName).toBe("com.jingdong.app.mall");

    const waitEl = buildTapBlock({
      action: "waitForElement",
      node: makeNode(),
      snapshot: snap,
      waitSec: 4,
      onMissing: "skip",
    });
    expect(waitEl.type).toBe("waitForElement");
    expect(waitEl.params?.onMissing).toBe("skip");

    const swipeLeft = buildTapBlock({ action: "swipeDir", swipeDir: "left", waitSec: 1 });
    expect(swipeLeft.type).toBe("rawJs");
    expect(String(swipeLeft.params?.code ?? "")).toContain('__swipeDir("left", 420, "step")');
    expect(describeBlockHuman({ id: "sw1", ...swipeLeft }).tag).toBe("滑动");

    const httpBlock1 = buildHttpRequestBlock({
      method: "POST",
      url: "https://api.example.com/task?token=secret123&page=1",
      headers: {
        Cookie: "pt_key=abc; pt_pin=xyz",
        "User-Agent": "AutoJs6",
      },
      body: { action: "claim", secret: "topsecret" },
    });
    const httpBlock2 = buildHttpRequestBlock({
      method: "GET",
      url: "https://api.example.com/status",
    });
    const httpCode1 = String(httpBlock1.params?.code ?? "");
    expect(httpCode1).not.toContain("secret123");
    expect(httpCode1).not.toContain("pt_key=abc");
    expect(httpCode1).not.toContain("topsecret");
    expect(httpCode1).toContain('"Cookie": "REDACTED_CREDENTIAL"');
    expect(httpCode1).toContain("<请替换为有效凭证>");
    expect(describeBlockHuman({ id: "h1", ...httpBlock1 }).tag).toBe("网络请求");

    // Verify unwrapped tap click snippet has zero diagnostics beyond baseline STATIC_LIMIT
    const tapClickSnippet = String(
      buildTapBlock({ action: "click", node: makeNode(), snapshot: snap }).params?.code ?? "",
    );
    const snippetDiags = diagnoseScript(tapClickSnippet, emptyPlugins).filter(
      (d) => d.code !== "STATIC_LIMIT",
    );
    expect(snippetDiags).toEqual([]);

    const combined = wrapScriptWithGuards(
      generateCode({
        id: "full-flow",
        name: "full-flow",
        targetVersion: "6.8.0+",
        runtime: "Rhino 2.0.0-SNAPSHOT",
        root: [
          { id: "l1", ...launch },
          { id: "w1", ...waitEl },
          { id: "sw1", ...swipeLeft },
          { id: "h1", ...httpBlock1 },
          { id: "h2", ...httpBlock2 },
        ],
        modules: [],
      }),
      DEFAULT_STUDIO_GUARDS,
    );
    const diags = diagnoseScript(combined, emptyPlugins).filter((d) => d.code !== "STATIC_LIMIT");
    expect(diags).toEqual([]);
  });

  it("filters off-screen ghost nodes in __findVisibleOne, excludes AutoJs6 pkg, and intercepts location/leave popups", () => {
    const clickBlock = buildTapBlock({
      action: "click",
      node: makeNode(),
      snapshot: makeSnapshot([makeNode()]),
    });
    const rawCode = String(clickBlock.params?.code ?? "");
    expect(rawCode).toContain("__findVisibleOne");
    const wrapped = wrapScriptWithGuards(rawCode, DEFAULT_STUDIO_GUARDS);
    expect(diagnoseScript(wrapped, emptyPlugins).filter((d) => d.code !== "STATIC_LIMIT")).toEqual(
      [],
    );

    const header = wrapped.split("// [TAP:click]")[0];
    const clickedPts: [number, number][] = [];
    const nodeClicks: string[] = [];
    const makeWidget = (opts: {
      rect: { left: number; top: number; right: number; bottom: number };
      clickable?: boolean;
      clickResult?: boolean;
      parent?: unknown;
      idLabel?: string;
      cls?: string;
    }) => ({
      className: () => opts.cls ?? "android.widget.TextView",
      bounds: () => ({
        ...opts.rect,
        width: () => opts.rect.right - opts.rect.left,
        height: () => opts.rect.bottom - opts.rect.top,
        centerX: () => Math.round((opts.rect.left + opts.rect.right) / 2),
        centerY: () => Math.round((opts.rect.top + opts.rect.bottom) / 2),
      }),
      clickable: () => Boolean(opts.clickable),
      click: () => {
        if (opts.idLabel) nodeClicks.push(opts.idLabel);
        return opts.clickResult !== undefined ? opts.clickResult : true;
      },
      parent: () => opts.parent ?? null,
    });

    const ghostRight = makeWidget({ rect: { left: 1500, top: 300, right: 1800, bottom: 420 } });
    const ghostZero = makeWidget({ rect: { left: 100, top: 100, right: 100, bottom: 100 } });
    const visibleNode = makeWidget({
      rect: { left: 120, top: 600, right: 420, bottom: 720 },
      clickable: true,
      idLabel: "visible-btn",
    });

    const cancelLocBtn = makeWidget({
      rect: { left: 200, top: 1600, right: 450, bottom: 1720 },
      clickable: true,
      idLabel: "loc-cancel",
    });
    const locPrompt = makeWidget({ rect: { left: 100, top: 1300, right: 900, bottom: 1500 } });

    const env = new Function(
      "device",
      "click",
      "textMatches",
      "textContains",
      "descContains",
      "sleep",
      "toastLog",
      "swipe",
      "gesture",
      "back",
      "currentPackage",
      `${header}\nreturn { __findVisibleOne: __findVisibleOne, __clickByBounds: __clickByBounds, __guardCheck: __guardCheck, __isSelfPkg: __isSelfPkg, __getInitialHostPkg: __getInitialHostPkg };`,
    )(
      { width: 1440, height: 3168 },
      (x: number, y: number) => clickedPts.push([x, y]),
      (re: RegExp) => ({
        find: () => {
          if (re.test("定位服务未开启")) return [locPrompt];
          if (re.test("取消")) return [cancelLocBtn];
          return [];
        },
      }),
      () => ({ exists: () => false }),
      () => ({ exists: () => false }),
      () => undefined,
      () => undefined,
      () => undefined,
      () => undefined,
      () => undefined,
      () => "org.autojs.autojs6",
    ) as {
      __findVisibleOne: (sel: unknown, ms: number) => unknown;
      __clickByBounds: (node: unknown) => boolean;
      __guardCheck: () => void;
      __isSelfPkg: (pkg: string) => boolean;
      __getInitialHostPkg: () => string;
    };

    expect(env.__findVisibleOne({ find: () => [ghostRight, ghostZero, visibleNode] }, 0)).toBe(
      visibleNode,
    );
    expect(env.__isSelfPkg("org.autojs.autojs6")).toBe(true);
    expect(env.__isSelfPkg("com.jingdong.app.mall")).toBe(false);
    expect(env.__getInitialHostPkg()).toBe("");

    expect(env.__clickByBounds(visibleNode)).toBe(true);
    expect(clickedPts).toContainEqual([270, 660]);
    expect(nodeClicks).not.toContain("visible-btn");

    env.__guardCheck();
    expect(clickedPts).toContainEqual([325, 1660]);
  });

  it("supports step/half swipeDir, waitSec, waitCountdown, and landing-page detection in Rhino ES5", () => {
    const stepBlock = buildTapBlock({ action: "swipeDir", swipeDir: "up" });
    const halfBlock = buildTapBlock({ action: "swipeDir", swipeDir: "down", swipeSpan: "half" });
    const waitBlock = buildTapBlock({ action: "waitSec", waitSec: 8 });
    const cdBlock = buildTapBlock({ action: "waitCountdown", waitSec: 15, scrollWhileWait: true });

    expect(String(stepBlock.params?.code)).toContain('__swipeDir("up", 420, "step")');
    expect(String(halfBlock.params?.code)).toContain('__swipeDir("down", 500, "half")');
    expect(String(waitBlock.params?.code)).toContain("sleep(8000);");
    expect(String(cdBlock.params?.code)).toContain("__waitCountdown(15, true);");

    const script = wrapScriptWithGuards(
      [
        stepBlock.params?.code,
        halfBlock.params?.code,
        waitBlock.params?.code,
        cdBlock.params?.code,
      ].join("\n"),
      { autoDismissPopups: true, pauseOnCaptcha: true, ratioCoords: true },
    );
    const diags = diagnoseScript(script, emptyPlugins);
    expect(
      diags.filter(
        (d) => d.code !== "STATIC_LIMIT" && (d.severity === "ERROR" || d.severity === "WARN"),
      ),
    ).toEqual([]);

    const swipes: number[][] = [];
    const header = script.split("// [TAP:swipeDir]")[0];
    let hasDone = false;
    let hasCountdown = true;
    let scrollCalls = 0;

    const env = new Function(
      "device",
      "swipe",
      "sleep",
      "textMatches",
      "descMatches",
      "textContains",
      "descContains",
      "currentPackage",
      `${header}\nreturn { __swipeDir: __swipeDir, __waitCountdown: __waitCountdown };`,
    )(
      { width: 1080, height: 2400 },
      (x1: number, y1: number, x2: number, y2: number, d: number) => {
        swipes.push([x1, y1, x2, y2, d]);
        scrollCalls++;
        if (scrollCalls >= 1) {
          hasCountdown = false;
          hasDone = true;
        }
      },
      () => undefined,
      () => ({
        find: () =>
          hasCountdown
            ? [
                {
                  bounds: () => ({ left: 100, top: 200, right: 300, bottom: 260 }),
                },
              ]
            : [],
      }),
      () => ({ find: () => [] }),
      (kw: string) => ({ exists: () => hasDone && kw === "已完成" }),
      () => ({ exists: () => false }),
      () => "com.jingdong.app.mall",
    ) as {
      __swipeDir: (dir: string, dur?: number, span?: string) => void;
      __waitCountdown: (sec: number, scroll: boolean) => boolean;
    };

    env.__swipeDir("up");
    env.__swipeDir("down", 500, "half");
    expect(swipes[0]).toEqual([540, Math.round(2400 * 0.62), 540, Math.round(2400 * 0.38), 420]);
    expect(swipes[1]).toEqual([540, Math.round(2400 * 0.28), 540, Math.round(2400 * 0.72), 500]);

    hasDone = true;
    hasCountdown = false;
    expect(env.__waitCountdown(12, true)).toBe(true);

    const taskBtn = makeNode({
      text: "去完成",
      bounds: { left: 700, top: 1200, right: 980, bottom: 1280 },
    });
    expect(isTaskEntryNode(taskBtn)).toBe(true);

    const landingSnap = makeSnapshot([makeNode({ text: "浏览15秒可得京豆" })]);
    const landing = detectLandingContext(landingSnap);
    expect(landing.detected).toBe(true);
    expect(landing.suggestedSec).toBe(17);
  });

  it("formats semantic container labels using representative child text and generates semantic selectors for blank parent cards", () => {
    const parentCard = makeNode({
      index: 0,
      parentIndex: -1,
      depth: 27,
      className: "android.view.View",
      text: "",
      desc: "",
      id: "",
      clickable: true,
      bounds: { left: 28, top: 2736, right: 1412, bottom: 3000 },
    });
    const childText = makeNode({
      index: 1,
      parentIndex: 0,
      depth: 28,
      className: "android.widget.TextView",
      text: "浏览惊喜好物(2/20)",
      desc: "",
      id: "",
      clickable: false,
      bounds: { left: 260, top: 2792, right: 1028, bottom: 2860 },
    });
    const snap: UiSnapshot = {
      nodes: [parentCard, childText],
      window: { packageName: "com.jingdong.app.mall" },
      screen: { width: 1440, height: 3168 },
      source: "ui_dump",
      truncated: false,
      capturedAt: Date.now(),
      signature: "sig-semantic",
    };

    expect(formatNodeSemanticLabel(parentCard, snap.nodes)).toBe("含「浏览惊喜好物(2/20)」");
    expect(describeNodeRoleTag(parentCard)).toBe("可点卡片");

    const block = buildTapBlock({
      action: "click",
      node: parentCard,
      snapshot: snap,
    });
    const code = String(block.params?.code ?? "");
    expect(code).toContain("浏览惊喜好物");
    expect(code).not.toContain('className("android.view.View")');
  });

  it("prioritizes coordinate click in __clickByBounds and targets duplicate buttons via __findNearAnchor", () => {
    const row1Card = makeNode({
      index: 0,
      parentIndex: -1,
      depth: 27,
      text: "",
      desc: "",
      id: "",
      className: "android.view.View",
      clickable: true,
      bounds: { left: 28, top: 2220, right: 1412, bottom: 2480 },
    });
    const row1Title = makeNode({
      index: 1,
      parentIndex: 0,
      depth: 28,
      id: "",
      text: "分享得红包",
      clickable: false,
      bounds: { left: 260, top: 2280, right: 800, bottom: 2350 },
    });
    const row1Btn = makeNode({
      index: 2,
      parentIndex: 0,
      depth: 28,
      id: "",
      className: "android.widget.TextView",
      text: "去看看",
      clickable: false,
      bounds: { left: 1156, top: 2316, right: 1308, bottom: 2376 },
    });
    const row2Card = makeNode({
      index: 3,
      parentIndex: -1,
      depth: 27,
      text: "",
      desc: "",
      id: "",
      className: "android.view.View",
      clickable: true,
      bounds: { left: 28, top: 2736, right: 1412, bottom: 3000 },
    });
    const row2Title = makeNode({
      index: 4,
      parentIndex: 3,
      depth: 28,
      id: "",
      text: "浏览惊喜好物(2/20)",
      clickable: false,
      bounds: { left: 260, top: 2792, right: 1028, bottom: 2860 },
    });
    const row2Btn = makeNode({
      index: 5,
      parentIndex: 3,
      depth: 28,
      id: "",
      className: "android.widget.TextView",
      text: "去看看",
      clickable: false,
      bounds: { left: 1156, top: 2836, right: 1308, bottom: 2900 },
    });

    const row2ImgHash = makeNode({
      index: 6,
      parentIndex: 3,
      depth: 29,
      id: "",
      className: "android.widget.Image",
      text: "015306c06c04d45a.png",
      clickable: false,
      bounds: { left: 60, top: 2784, right: 232, bottom: 2956 },
    });

    const snap: UiSnapshot = {
      nodes: [row1Card, row1Title, row1Btn, row2Card, row2ImgHash, row2Title, row2Btn],
      window: { packageName: "com.jingdong.app.mall" },
      screen: { width: 1440, height: 3168 },
      source: "ui_dump",
      truncated: false,
      capturedAt: Date.now(),
      signature: "sig-anchor",
    };

    const block = buildTapBlock({
      action: "click",
      node: row2Card,
      snapshot: snap,
    });
    const rawCode = String(block.params?.code ?? "");
    expect(rawCode).toContain('__findNearAnchor(textContains("浏览惊喜好物")');
    expect(rawCode).toContain("去看看");

    const wrapped = wrapScriptWithGuards(rawCode, DEFAULT_STUDIO_GUARDS);
    expect(diagnoseScript(wrapped, emptyPlugins).filter((d) => d.code !== "STATIC_LIMIT")).toEqual(
      [],
    );

    const clicked: [number, number][] = [];
    const makeW = (b: { left: number; top: number; right: number; bottom: number }) => ({
      className: () => "android.widget.TextView",
      bounds: () => ({
        ...b,
        width: () => b.right - b.left,
        height: () => b.bottom - b.top,
        centerX: () => Math.round((b.left + b.right) / 2),
        centerY: () => Math.round((b.top + b.bottom) / 2),
      }),
      clickable: () => false,
      click: () => false,
      parent: () => null,
    });
    const wAnchor = makeW(row2Title.bounds);
    const wBtn1 = makeW(row1Btn.bounds);
    const wBtn2 = makeW(row2Btn.bounds);

    const makeSelector = (matches: unknown[]) => {
      const sel: Record<string, unknown> = {
        exists: () => matches.length > 0,
        find: () => matches,
      };
      sel.className = () => sel;
      sel.depth = () => sel;
      return sel;
    };

    new Function(
      "device",
      "click",
      "text",
      "textContains",
      "descContains",
      "textMatches",
      "sleep",
      "toastLog",
      "swipe",
      "gesture",
      "back",
      "currentPackage",
      wrapped,
    )(
      { width: 1440, height: 3168 },
      (x: number, y: number) => clicked.push([x, y]),
      (kw: string) => makeSelector(kw === "去看看" ? [wBtn1, wBtn2] : []),
      (kw: string) => makeSelector(kw === "浏览惊喜好物" ? [wAnchor] : []),
      () => makeSelector([]),
      () => makeSelector([]),
      () => undefined,
      () => undefined,
      () => undefined,
      () => undefined,
      () => undefined,
      () => "com.jingdong.app.mall",
    );

    expect(clicked).toEqual([[1232, 2868]]);
  });
});
