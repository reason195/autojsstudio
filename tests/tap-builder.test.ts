import { describe, expect, it } from "vitest";

import type { UiNode, UiSnapshot } from "../lib/mcp/ui-tree";
import {
  buildTapBlock,
  computeNodeRatio,
  DEFAULT_STUDIO_GUARDS,
  describeBlockHuman,
  wrapScriptWithGuards,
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
    expect(describeBlockHuman({ id: "b1", ...block }).title).toContain("点一下「立即签到」");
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
    expect(describeBlockHuman({ id: "b2", ...block }).tag).toBe("识字/比例");
  });

  it("leaves plain scripts untouched when no studio helpers are referenced", () => {
    const plain = 'auto.waitFor();\ntoastLog("hi");';
    expect(wrapScriptWithGuards(plain, DEFAULT_STUDIO_GUARDS)).toBe(plain);
  });
});
