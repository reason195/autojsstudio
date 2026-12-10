import { describe, expect, it } from "vitest";
import { parseUiDumpResult } from "../lib/mcp/ui-tree";
import {
  availableActions,
  clickableCompass,
  escapeRegex,
  generateActionCode,
  isVolatileText,
  matchLocal,
  proposeSelectors,
  selectorToExpr,
  selectorToMcpJson,
  toBlock,
  withDeviceCount,
} from "../lib/autojs/selector-codegen";

const B = (l: number, t: number, r: number, b: number) => ({
  left: l,
  top: t,
  right: r,
  bottom: b,
});
const nodes = parseUiDumpResult({
  nodes: [
    { depth: 0, className: "android.widget.FrameLayout", bounds: B(0, 0, 1080, 2340) },
    {
      depth: 1,
      className: "android.widget.LinearLayout",
      clickable: true,
      bounds: B(0, 100, 1080, 300),
    },
    {
      depth: 2,
      className: "android.widget.TextView",
      text: "更多任务",
      bounds: B(40, 120, 240, 200),
    },
    {
      depth: 1,
      className: "android.widget.Button",
      id: "com.x:id/ok",
      text: "确定",
      clickable: true,
      bounds: B(0, 400, 500, 500),
    },
    {
      depth: 1,
      className: "android.widget.Button",
      text: "去完成",
      clickable: true,
      bounds: B(0, 600, 500, 700),
    },
    {
      depth: 1,
      className: "android.widget.Button",
      text: "去完成",
      clickable: true,
      bounds: B(0, 800, 500, 900),
    },
    {
      depth: 1,
      className: "android.widget.EditText",
      id: "com.x:id/input",
      editable: true,
      bounds: B(0, 1000, 1080, 1100),
    },
    { depth: 1, className: "android.view.View", bounds: B(10, 1200, 110, 1300) },
    { depth: 1, className: "android.widget.TextView", text: "128", bounds: B(0, 1400, 100, 1450) },
    {
      depth: 1,
      className: "androidx.recyclerview.widget.RecyclerView",
      scrollable: true,
      bounds: B(0, 1500, 1080, 2300),
    },
  ],
}).nodes;

describe("selector-codegen", () => {
  it("prefers id and is sorted by score", () => {
    const c = proposeSelectors(nodes[3], nodes);
    expect(c[0].expr).toBe('id("com.x:id/ok")');
    expect(c[0].localCount).toBe(1);
    expect(c.map((x) => x.score)).toEqual([...c.map((x) => x.score)].sort((a, b) => b - a));
    expect(c.some((x) => x.expr.startsWith("idMatches"))).toBe(true);
    expect(c[c.length - 1].strategy).toBe("bounds");
  });

  it("adds constraints for duplicates and warns when still not unique", () => {
    const c = proposeSelectors(nodes[4], nodes);
    const text = c.find((x) => x.strategy === "text")!;
    expect(text.localCount).toBe(2);
    expect(text.warnings.join()).toMatch(/不唯一/);
    const structure = c.find((x) => x.strategy === "structure")!;
    expect(structure.localCount).toBe(1);
  });

  it("uses compass for non-clickable child", () => {
    expect(clickableCompass(nodes[2], nodes)).toBe("p1");
    expect(clickableCompass(nodes[3], nodes)).toBe("");
    const c = proposeSelectors(nodes[2], nodes)[0];
    expect(c.compass).toBe("p1");
    const code = generateActionCode(c, "click");
    expect(code).toContain('compass("p1")');
    expect(toBlock(c, "click").type).toBe("rawJs");
  });

  it("falls back to bounds center when no selector", () => {
    const c = proposeSelectors(nodes[7], nodes);
    const b = c.find((x) => x.strategy === "bounds")!;
    expect(generateActionCode(b, "click")).toBe("click(60, 1250);");
    expect(toBlock(b, "click")).toEqual({ type: "clickPoint", params: { x: 60, y: 1250 } });
  });

  it("penalizes volatile text", () => {
    expect(isVolatileText("128")).toBe(true);
    expect(isVolatileText("00:12")).toBe(true);
    expect(isVolatileText("签到")).toBe(false);
    const c = proposeSelectors(nodes[8], nodes).find((x) => x.strategy === "text")!;
    expect(c.warnings.join()).toMatch(/变化/);
  });

  it("escapes strings and regex", () => {
    expect(selectorToExpr([{ key: "text", value: 'a"b\n' }])).toBe('text("a\\"b\\n")');
    expect(escapeRegex("a.b(c)")).toBe("a\\.b\\(c\\)");
    expect(
      selectorToMcpJson([
        { key: "text", value: "x" },
        { key: "depth", value: 2 },
      ]),
    ).toEqual({ text: "x", depth: 2 });
    expect(matchLocal([{ key: "idMatches", value: ".*/ok" }], nodes)).toHaveLength(1);
  });

  it("generates action code with null checks", () => {
    const c = proposeSelectors(nodes[6], nodes)[0];
    expect(generateActionCode(c, "setText", { text: "hi" })).toBe(
      'var w = id("com.x:id/input").findOne(3000);\nif (w) w.setText("hi");',
    );
    expect(generateActionCode(c, "waitFor")).toContain(
      'id("com.x:id/input").findOne(5000);\nif (!w) toastLog(',
    );
    expect(generateActionCode(c, "waitFor")).not.toContain(".waitFor()");
    const t = proposeSelectors(nodes[3], nodes)
      .filter((x) => x.strategy !== "bounds")
      .map((x) => x.label);
    expect(t.slice(0, 4)).toEqual(["ID", "ID 正则", "文本 + 类名", "文本"]);
    expect(t).not.toContain("文本包含");
    expect(generateActionCode(c, "exists")).toContain(".exists()");
    expect(generateActionCode(c, "longClick", { timeout: 1000 })).toContain("findOne(1000)");
    const list = proposeSelectors(nodes[9], nodes)[0];
    expect(generateActionCode(list, "scrollForward")).toContain("scrollForward()");
    expect(generateActionCode(list, "swipe", { node: nodes[9] })).toBe(
      "swipe(540, 2100, 540, 1700, 450);",
    );
  });

  it("lists available actions by flags", () => {
    expect(availableActions(nodes[6])).toContain("setText");
    expect(availableActions(nodes[9])).toContain("scrollForward");
    expect(availableActions(nodes[3])).not.toContain("setText");
  });

  it("maps to blocks", () => {
    const id = proposeSelectors(nodes[3], nodes)[0];
    expect(toBlock(id, "click")).toEqual({
      type: "clickSelector",
      params: { id: "com.x:id/ok", timeout: 3000 },
    });
    expect(toBlock(id, "waitFor")).toEqual({
      type: "waitForElement",
      params: { id: "com.x:id/ok", timeout: 5000 },
    });
    const input = proposeSelectors(nodes[6], nodes)[0];
    expect(toBlock(input, "setText", { text: "a" })).toEqual({
      type: "inputText",
      params: { id: "com.x:id/input", text: "a", timeout: 3000 },
    });
    expect(toBlock(id, "longClick").type).toBe("rawJs");
    expect(toBlock(id, "swipe", { node: nodes[9] }).type).toBe("swipe");
  });

  it("applies device count", () => {
    const c = proposeSelectors(nodes[3], nodes)[0];
    const d = withDeviceCount(c, 3);
    expect(d.deviceCount).toBe(3);
    expect(d.score).toBeLessThan(c.score);
    expect(withDeviceCount(c, null)).toBe(c);
  });
});
