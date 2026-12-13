import { describe, expect, it, vi } from "vitest";
import type { McpTool } from "../lib/mcp/client";
import type { McpSession } from "../lib/mcp/session";
import {
  buildNodeLineage,
  buildUiTreeScript,
  canReadUiTree,
  countSelectorMatches,
  extractMarkedPayload,
  findNodeAtPoint,
  findNodesAtPoint,
  findSemanticHitChain,
  getAncestors,
  getDescendants,
  linkParentsByDepth,
  normalizeUiNode,
  parseScreenshotResult,
  parseUiautomatorXml,
  parseUiDumpResult,
  readUiTree,
  UiTreeError,
} from "../lib/mcp/ui-tree";

const tool = (name: string, props: Record<string, unknown> = {}): McpTool => ({
  name,
  inputSchema: { type: "object", properties: props },
});

const flat = [
  {
    depth: 0,
    index: 0,
    className: "android.widget.FrameLayout",
    bounds: { left: 0, top: 0, right: 1080, bottom: 2340 },
  },
  {
    depth: 1,
    index: 0,
    className: "android.widget.LinearLayout",
    clickable: true,
    bounds: { left: 0, top: 100, right: 1080, bottom: 300 },
  },
  {
    depth: 2,
    index: 0,
    className: "android.widget.TextView",
    text: "签到",
    bounds: { left: 40, top: 120, right: 240, bottom: 200 },
  },
  {
    depth: 1,
    index: 1,
    className: "android.widget.Button",
    resourceId: "com.x:id/ok",
    contentDescription: "确定",
    bounds: { left: 0, top: 400, right: 500, bottom: 500 },
  },
];

function session(
  tools: McpTool[],
  impl: (name: string, args: Record<string, unknown>) => unknown,
): McpSession {
  const callTool = vi.fn(async (t: McpTool, args: Record<string, unknown>) => impl(t.name, args));
  return {
    client: { callTool } as unknown as McpSession["client"],
    tools,
    mode: "modern",
    protocolVersion: "x",
    endpoint: "http://127.0.0.1/mcp",
  };
}

describe("ui-tree parsing", () => {
  it("normalizes aliases and bounds", () => {
    const n = normalizeUiNode(flat[3], 3);
    expect(n.id).toBe("com.x:id/ok");
    expect(n.desc).toBe("确定");
    expect(n.center).toEqual([250, 450]);
    expect(n.enabled).toBe(true);
    expect(normalizeUiNode({ bounds: "[1,2][3,4]" }, 0).bounds).toEqual({
      left: 1,
      top: 2,
      right: 3,
      bottom: 4,
    });
  });

  it("links parents by depth", () => {
    const nodes = linkParentsByDepth(flat.map((n, i) => normalizeUiNode(n, i)));
    expect(nodes.map((n) => n.parentIndex)).toEqual([-1, 0, 1, 0]);
    expect(getAncestors(nodes, nodes[2]).map((n) => n.index)).toEqual([1, 0]);
  });

  it("parses flat structuredContent, recursive children and embedded text JSON", () => {
    const a = parseUiDumpResult({
      structuredContent: { nodes: flat, screen: { width: 1080, height: 2340 } },
    });
    expect(a.nodes).toHaveLength(4);
    expect(a.screen).toEqual({ width: 1080, height: 2340 });
    const rec = {
      className: "Root",
      bounds: { left: 0, top: 0, right: 720, bottom: 1280 },
      children: [{ className: "A", children: [{ className: "B", text: "hi" }] }],
    };
    const b = parseUiDumpResult({
      content: [{ type: "text", text: JSON.stringify({ root: rec }) }],
    });
    expect(b.nodes.map((n) => [n.className, n.depth, n.parentIndex])).toEqual([
      ["Root", 0, -1],
      ["A", 1, 0],
      ["B", 2, 1],
    ]);
    expect(b.screen.width).toBe(720);
    expect(b.signature).toMatch(/#3:/);
  });

  it("extracts marked script output among log noise", () => {
    const text = `log line\n__UITREE__${JSON.stringify({ nodes: flat, truncated: true })}__END__\nbye`;
    expect(extractMarkedPayload(text)).toBeTruthy();
    const r = parseUiDumpResult({ content: [{ type: "text", text }] });
    expect(r.truncated).toBe(true);
    expect(r.nodes).toHaveLength(4);
  });

  it("parses uiautomator xml", () => {
    const xml = `<hierarchy><node index="0" class="F" bounds="[0,0][100,100]"><node index="0" class="android.widget.EditText" text="a&amp;b" resource-id="x:id/e" bounds="[0,0][50,50]" /></node></hierarchy>`;
    const raw = parseUiautomatorXml(xml);
    expect(raw).toHaveLength(2);
    const r = parseUiDumpResult(xml);
    expect(r.nodes[1]).toMatchObject({
      text: "a&b",
      id: "x:id/e",
      editable: true,
      depth: 1,
      parentIndex: 0,
    });
  });

  it("throws PARSE / ACCESSIBILITY_OFF errors", () => {
    expect(() => parseUiDumpResult("not json")).toThrow(UiTreeError);
    try {
      parseUiDumpResult({ structuredContent: { error: "Accessibility service not enabled" } });
    } catch (e) {
      expect((e as UiTreeError).code).toBe("ACCESSIBILITY_OFF");
    }
  });

  it("finds smallest node at point and returns ranked overlapping nodes", () => {
    const nodes = parseUiDumpResult({ nodes: flat }).nodes;
    expect(findNodeAtPoint(nodes, 100, 150)?.text).toBe("签到");
    expect(findNodeAtPoint(nodes, 900, 200)?.index).toBe(1);
    expect(findNodeAtPoint(nodes, 5000, 5000)).toBeUndefined();

    const hits = findNodesAtPoint(nodes, 100, 150);
    expect(hits.map((n) => n.index)).toEqual([2, 1, 0]);
    expect(hits[0]).toEqual(findNodeAtPoint(nodes, 100, 150));
    expect(findNodesAtPoint(nodes, 5000, 5000)).toEqual([]);
    expect(findNodesAtPoint(nodes, Number.NaN, 150)).toEqual([]);
    expect(findNodesAtPoint(nodes, 100, Number.NaN)).toEqual([]);
    expect(findNodesAtPoint(nodes, Number.POSITIVE_INFINITY, 150)).toEqual([]);
    expect(findNodeAtPoint(nodes, Number.NaN, Number.NaN)).toBeUndefined();
  });

  it("builds ES5 script with markers and limits", () => {
    const s = buildUiTreeScript({ maxNodes: 50, maxDepth: 10 });
    expect(s).toContain("auto.root");
    expect(s).toContain("MAX = 50");
    expect(s).toContain("__UITREE__");
    expect(s).not.toMatch(/\b(?:let|const)\b|=>/);
    expect(s).not.toContain("auto.waitFor");
    expect(s).toContain("auto.service");
  });

  it("parses screenshot image content", () => {
    const s = parseScreenshotResult({
      content: [{ type: "image", data: "AAAA", mimeType: "image/jpeg" }],
      structuredContent: { width: 1080, height: 2340 },
    });
    expect(s).toEqual({ uri: "data:image/jpeg;base64,AAAA", width: 1080, height: 2340 });
    expect(parseScreenshotResult({ content: [] })).toBeUndefined();
  });
});

describe("readUiTree I/O", () => {
  it("reports capabilities", () => {
    expect(canReadUiTree([tool("ui_dump"), tool("screen_capture")])).toEqual({
      dump: true,
      script: false,
      screenshot: true,
    });
  });

  it("prefers ui_dump and attaches screenshot", async () => {
    const s = session(
      [tool("ui_dump"), tool("screen_capture"), tool("script_run", { code: {} })],
      (name, args) => {
        if (name === "ui_dump") {
          expect(args).toMatchObject({ format: "json", maxNodes: 400, visibleOnly: true });
          return { structuredContent: { nodes: flat } };
        }
        if (name === "screen_capture")
          return { content: [{ type: "image", data: "QQ==", mimeType: "image/png" }] };
        throw new Error("unexpected");
      },
    );
    const snap = await readUiTree(s);
    expect(snap.source).toBe("ui_dump");
    expect(snap.screenshot?.uri).toContain("base64,QQ==");
    expect(snap.screenshot?.width).toBe(1080);
  });

  it("falls back to script when ui_dump fails", async () => {
    const s = session([tool("ui_dump"), tool("script_run", { code: {} })], (name, args) => {
      if (name === "ui_dump") return { isError: true, content: [{ type: "text", text: "boom" }] };
      expect(String(args.code)).toContain("auto.root");
      return {
        content: [{ type: "text", text: `__UITREE__${JSON.stringify({ nodes: flat })}__END__` }],
      };
    });
    const snap = await readUiTree(s, { withScreenshot: false });
    expect(snap.source).toBe("script");
    expect(snap.nodes).toHaveLength(4);
  });

  it("does not use uiautomator unless allowed", async () => {
    const calls: string[] = [];
    const s = session([tool("script_run", { code: {} })], (_n, args) => {
      const code = String(args.code);
      calls.push(code.includes("uiautomator") ? "ua" : "script");
      if (code.includes("uiautomator"))
        return {
          content: [
            {
              type: "text",
              text: `__UITREE__${JSON.stringify({ xml: '<hierarchy><node class="A" bounds="[0,0][10,10]"/></hierarchy>' })}__END__`,
            },
          ],
        };
      return {
        content: [
          { type: "text", text: `__UITREE__{"error":"accessibility root unavailable"}__END__` },
        ],
      };
    });
    await expect(readUiTree(s, { withScreenshot: false })).rejects.toMatchObject({
      code: "ACCESSIBILITY_OFF",
    });
    expect(calls).toEqual(["script"]);
    const snap = await readUiTree(s, { withScreenshot: false, allowUiautomator: true });
    expect(snap.source).toBe("uiautomator");
  });

  it("errors with NO_TOOL and TIMEOUT", async () => {
    await expect(readUiTree(session([], () => ({})))).rejects.toMatchObject({ code: "NO_TOOL" });
    const slow = session([tool("ui_dump")], () => new Promise(() => undefined));
    await expect(readUiTree(slow, { timeoutMs: 20, withScreenshot: false })).rejects.toMatchObject({
      code: "TIMEOUT",
    });
  });

  it("counts selector matches via ui_find", async () => {
    const s = session([tool("ui_find")], () => ({ structuredContent: { count: 2 } }));
    expect(await countSelectorMatches(s, { text: "签到" })).toBe(2);
    expect(
      await countSelectorMatches(
        session([], () => ({})),
        { text: "x" },
      ),
    ).toBeNull();
  });

  it("isolates foreground lineage in findSemanticHitChain and excludes giant shells and occluded siblings", () => {
    const nodes = parseUiDumpResult({
      nodes: [
        { depth: 0, className: "android.widget.FrameLayout", bounds: "[0,0][1440,3168]" },
        { depth: 1, className: "android.widget.LinearLayout", bounds: "[0,776][1440,3104]" },
        // Foreground popup card & text (depth 3..4)
        {
          depth: 2,
          className: "android.view.View",
          bounds: "[28,2736][1412,3000]",
          clickable: true,
        },
        {
          depth: 3,
          className: "android.widget.TextView",
          text: "浏览惊喜好物(2/20)",
          bounds: "[260,2792][1028,2860]",
          clickable: false,
        },
        // Occluded background branch at same coordinates (depth 2..3)
        {
          depth: 2,
          className: "android.view.View",
          id: "com.jingdong.app.mall:id/skuId_100164261594",
          bounds: "[32,2616][1408,3104]",
          clickable: true,
        },
        {
          depth: 2,
          className: "android.widget.Button",
          desc: "自营 半亩花田控油蓬松洗发水100g",
          bounds: "[32,2616][1408,3084]",
          clickable: true,
        },
      ],
    }).nodes;

    const screen = { width: 1440, height: 3168 };
    const chain = findSemanticHitChain(nodes, 644, 2826, screen);
    const texts = chain.map((n) => n.text || n.desc);
    expect(texts[0]).toBe("浏览惊喜好物(2/20)");
    expect(chain.some((n) => n.index === 2)).toBe(true); // parent clickable card
    expect(chain.some((n) => (n.desc || "").includes("半亩花田"))).toBe(false);
    expect(chain.some((n) => n.index === 0 || n.index === 1)).toBe(false);

    // Selecting the unlabeled parent card preserves its representative child for drill-down
    const parentCard = nodes[2];
    expect(getDescendants(nodes, parentCard).map((n) => n.text)).toEqual(["浏览惊喜好物(2/20)"]);
    const parentLineage = buildNodeLineage(nodes, parentCard, screen);
    expect(parentLineage.some((n) => n.text === "浏览惊喜好物(2/20)")).toBe(true);
    expect(parentLineage.some((n) => n.index === 2)).toBe(true);
  });
});
