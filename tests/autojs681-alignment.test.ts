import { describe, expect, it } from "vitest";
import { restoreOpaqueBlocks, toAiProject } from "../lib/autojs/ai-projection";
import { aiProjectSchema } from "../lib/autojs/ai-schema";
import { generateCode } from "../lib/autojs/codegen";
import { diagnoseScript } from "../lib/autojs/diagnose";
import { emptyPlugins, type Project } from "../lib/autojs/models";
import { matchLocal, selectorToExpr } from "../lib/autojs/selector-codegen";
import {
  classifyRpcErrorObject,
  classifyToolFailure,
  formatHttpAuthError,
} from "../lib/mcp/error-codes";
import { parseCompactUiDumpText, parseUiDumpResult, type UiNode } from "../lib/mcp/ui-tree";
import {
  addBlockAtPath,
  describeBlock,
  updateBlockParamsAtPath,
} from "../lib/studio/block-editor";
import { sampleProject } from "../lib/studio/sample-project";

describe("AutoJs6 6.8.1 codegen & diagnostics alignment", () => {
  it("emits 3-Stamp Mail object signature for mailSend block", () => {
    const code = generateCode({
      ...sampleProject,
      root: [
        {
          id: "m1",
          type: "mailSend",
          params: { to: "ops@example.com", subject: "日报", body: "全部完成" },
        },
      ],
    });
    expect(code).toContain(
      'mail.send({ to: "ops@example.com", subject: "日报", text: "全部完成" });',
    );
    expect(code).not.toContain('mail.send("ops@example.com"');
  });

  it("recognizes AutoJs6 6.8.1 globals, selectors, and toolkit helpers without false positives", () => {
    const source = [
      'const node = select("text=登录 clickable").findOne(3000);',
      'if (node) smartClick(textMatch("登录"));',
      'dismissPopups(["跳过", "关闭"]);',
      'waitAsync("首页", 5000).click();',
      'log(WIDTH, HEIGHT, base64.encode("ok"), shizuku.hasPermission());',
    ].join("\n");
    const items = diagnoseScript(source, { ...emptyPlugins, flow: "available" });
    expect(items.some((d) => d.code === "UNDEFINED_IDENTIFIER")).toBe(false);
    expect(items.some((d) => d.code === "GLOBAL_SHADOW")).toBe(false);
  });

  it("warns when top-level declarations shadow AutoJs6 core globals", () => {
    const items = diagnoseScript('let text = "标题";\nclick(100, 200);', emptyPlugins);
    const shadow = items.find((d) => d.code === "GLOBAL_SHADOW");
    expect(shadow).toBeTruthy();
    expect(shadow?.message).toContain("text");
    expect(shadow?.fix).toContain("myText");

    // Function-local parameter shadowing should not trigger top-level GLOBAL_SHADOW.
    const localOnly = diagnoseScript(
      "function helper(text) { return text.trim(); }\nhelper('ok');",
      emptyPlugins,
    );
    expect(localOnly.some((d) => d.code === "GLOBAL_SHADOW")).toBe(false);
  });

  it("warns on *Matches with plain literals and accepts regex metacharacters", () => {
    const plain = diagnoseScript('textMatches("立即签到").findOne(3000);', emptyPlugins);
    const warn = plain.find((d) => d.code === "MATCHES_WHOLE_STRING");
    expect(warn).toBeTruthy();
    expect(warn?.fix).toContain("textMatch");
    expect(warn?.fix).toContain("textContains");

    const regex = diagnoseScript('textMatches("^立即签到.*$").findOne(3000);', emptyPlugins);
    expect(regex.some((d) => d.code === "MATCHES_WHOLE_STRING")).toBe(false);
  });
});

describe("AutoJs6 MCP Server v1.4.0 error classification & compact ui_dump", () => {
  it("classifies JSON-RPC PAIRING_REQUIRED, PAIRING_DENIED, and HTTP 401/403", () => {
    const pairing = classifyRpcErrorObject({
      code: -32001,
      message: "PAIRING_REQUIRED",
      data: { code: "PAIRING_REQUIRED", fingerprint: "AB12-CD34" },
    });
    expect(pairing?.code).toBe("PAIRING_REQUIRED");
    expect(pairing?.fingerprint).toBe("AB12-CD34");
    expect(pairing?.message).toContain("AB12-CD34");

    const denied = classifyRpcErrorObject({
      code: -32002,
      message: "PAIRING_DENIED",
      data: { code: "PAIRING_DENIED", reason: "expired" },
    });
    expect(denied?.code).toBe("PAIRING_DENIED");
    expect(denied?.message).toContain("expired");

    expect(formatHttpAuthError(401)).toContain("Bearer Token");
    expect(formatHttpAuthError(403, "lan only")).toContain("403");
    expect(formatHttpAuthError(500)).toBeNull();
  });

  it("classifies structured ToolErrorCodes with actionable Chinese hints", () => {
    const disabled = classifyToolFailure("ui_swipe", {
      isError: true,
      structuredContent: {
        code: "TOOL_DISABLED",
        message: "ui_swipe is switched off by the ui_gesture group",
      },
    });
    expect(disabled?.code).toBe("TOOL_DISABLED");
    expect(disabled?.message).toContain("ui_gesture");

    const a11y = classifyToolFailure("ui_dump", {
      isError: true,
      structuredContent: { code: "A11Y_SERVICE_NOT_RUNNING", message: "off" },
    });
    expect(a11y?.code).toBe("A11Y_SERVICE_NOT_RUNNING");
    expect(a11y?.message).toContain("Android 13+");

    const rate = classifyToolFailure("screen_capture", {
      isError: true,
      structuredContent: {
        code: "RATE_LIMITED",
        message: "screenshot quota 30 per min exceeded",
        retryAfterMs: 4200,
      },
    });
    expect(rate?.code).toBe("RATE_LIMITED");
    expect(rate?.retryAfterMs).toBe(4200);
    expect(rate?.message).toContain("每分钟 30 次");
    expect(rate?.message).toContain("5 秒");

    const cooldown = classifyToolFailure("screen_capture", {
      isError: true,
      structuredContent: {
        code: "HOST_ERROR",
        message: "media_projection consent denied, 60s cooldown active",
      },
    });
    expect(cooldown?.code).toBe("SCREEN_CONSENT_COOLDOWN");
    expect(cooldown?.retryAfterMs).toBe(60_000);
    expect(cooldown?.message).toContain("60 秒");
  });

  it("parses compact text ui_dump output from AutoJs6 MCP Server v1.4.0", () => {
    const compact = [
      "window: com.jingdong.app.mall/.MainFrameActivity snapshotId=snap_42",
      "#n0 android.widget.FrameLayout [0,0][1080,2400] c=(540,1200)",
      '  #n1 android.widget.TextView "领京豆" desc="签到领京豆" id=com.jingdong.app.mall:id/btn_sign [100,200][300,280] c=(200,240) clickable',
    ].join("\n");

    const raw = parseCompactUiDumpText(compact);
    expect(raw.window?.packageName).toBe("com.jingdong.app.mall");
    expect(raw.nodes).toHaveLength(2);

    const parsed = parseUiDumpResult({ content: [{ type: "text", text: compact }] });
    expect(parsed.nodes).toHaveLength(2);
    expect(parsed.nodes[1].ref).toBe("#n1");
    expect(parsed.nodes[1].text).toBe("领京豆");
    expect(parsed.nodes[1].desc).toBe("签到领京豆");
    expect(parsed.nodes[1].id).toBe("com.jingdong.app.mall:id/btn_sign");
    expect(parsed.nodes[1].clickable).toBe(true);
    expect(parsed.nodes[1].parentIndex).toBe(0);
    expect(parsed.window?.activity).toBe(".MainFrameActivity");
  });

  it("supports AutoJs6 6.8.1 selector keys in matchLocal and selectorToExpr", () => {
    const sampleNodes: UiNode[] = [
      {
        key: "0",
        index: 0,
        parentIndex: -1,
        depth: 1,
        indexInParent: 0,
        childCount: 0,
        className: "android.widget.TextView",
        text: "今日签到领京豆",
        desc: "签到入口",
        id: "com.demo:id/btn_checkin_main",
        bounds: { left: 10, top: 20, right: 200, bottom: 80 },
        center: [105, 50],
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
      },
    ];
    expect(matchLocal([{ key: "textMatch", value: "签到" }], sampleNodes)).toHaveLength(1);
    expect(matchLocal([{ key: "idEndsWith", value: "btn_checkin_main" }], sampleNodes)).toHaveLength(
      1,
    );
    expect(matchLocal([{ key: "contentContains", value: "入口" }], sampleNodes)).toHaveLength(1);
    expect(selectorToExpr([{ key: "textMatch", value: "签到" }])).toBe('textMatch("签到")');
  });
});

describe("AutoJs6 6.8.1 native blocks (codegen, editor, AI DSL, diagnostics)", () => {
  const NATIVE_681_TYPES = [
    "smartClick",
    "clickIfExists",
    "clickAny",
    "scrollUntil",
    "typeInto",
    "dismissPopups",
    "waitForStable",
    "waitForGone",
    "launchAndWait",
    "backUntil",
    "backToApp",
    "toggleNode",
    "selectClick",
  ] as const;

  it("adds, describes, generates valid AutoJs6 6.8.1 JS, and passes diagnostics for all 13 native blocks", () => {
    let project: Project = {
      id: "native-681",
      name: "AutoJs6 6.8.1 原生积木测试",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [],
      modules: [],
    };
    for (const type of NATIVE_681_TYPES) {
      project = addBlockAtPath(project, [], type);
    }
    expect(project.root).toHaveLength(NATIVE_681_TYPES.length);
    for (const block of project.root) {
      const info = describeBlock(block);
      expect(info.editable).toBe(true);
      expect(info.detail.length).toBeGreaterThan(0);
    }

    const code = generateCode(project);
    expect(code).toContain("if (!auto.service) auto.waitFor();");
    expect(code).toContain('smartClick(textContains("确定"), { timeout: 5000 });');
    expect(code).toContain('clickIfExists(textContains("关闭"), 1500);');
    expect(code).toContain(
      'clickAny([textContains("跳过"), textContains("关闭"), textContains("以后再说")], 3000);',
    );
    expect(code).toContain(
      'const _found = scrollUntil(textContains("目标项"), { direction: "down", maxSteps: 10, timeout: 800 });',
    );
    expect(code).toContain('typeInto(textContains("搜索"), "AutoJs6", { timeout: 5000 });');
    expect(code).toContain(
      'dismissPopups(["跳过", "关闭", "暂不", "以后再说", "取消", "我知道了"], { once: false, maxRounds: 3, timeout: 800 });',
    );
    expect(code).toContain('waitForStable(textContains("首页"), 8000).sync();');
    expect(code).toContain('waitForGone(textContains("加载中"), 10000).sync();');
    expect(code).toContain('launchAndWait("com.tencent.mm", { timeout: 10000 });');
    expect(code).toContain('backUntil(textContains("首页"), { maxTimes: 5, delay: 600 });');
    expect(code).toContain('backToApp("com.tencent.mm", { maxTimes: 5, delay: 600 });');
    expect(code).toContain('toggle(textContains("通知"), true, { timeout: 5000 });');
    expect(code).toContain('smartClick(select("text=\\"确定\\" clickable"), { timeout: 5000 });');

    const diagnostics = diagnoseScript(code, emptyPlugins);
    expect(diagnostics.some((d) => d.code === "JS_PARSE_ERROR")).toBe(false);
    expect(diagnostics.some((d) => d.code === "UNDEFINED_IDENTIFIER")).toBe(false);
    expect(diagnostics.some((d) => d.code === "GLOBAL_SHADOW")).toBe(false);
  });

  it("supports compass, boolean toggles, and option overrides in smartClick, typeInto, and dismissPopups", () => {
    let project: Project = {
      id: "native-opts",
      name: "参数覆盖测试",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [],
      modules: [],
    };
    project = addBlockAtPath(project, [], "smartClick");
    project = updateBlockParamsAtPath(project, [], project.root[0].id, {
      by: "textMatch",
      value: "去签到",
      timeout: 4000,
      climb: true,
      maxClimb: 6,
      gestureFallback: false,
      compass: "p2",
    });
    project = addBlockAtPath(project, [], "typeInto");
    project = updateBlockParamsAtPath(project, [], project.root[1].id, {
      by: "id",
      value: "com.demo:id/search",
      text: "京豆",
      clear: false,
      submit: true,
      verify: false,
      timeout: 3000,
    });
    project = addBlockAtPath(project, [], "dismissPopups");
    project = updateBlockParamsAtPath(project, [], project.root[2].id, {
      targets: "跳过, 关闭",
      once: true,
      maxRounds: 5,
      timeout: 600,
    });

    const code = generateCode(project);
    expect(code).toContain('textMatch("去签到").findOne(4000)');
    expect(code).toContain('.compass("p2")');
    expect(code).toContain("{ maxClimb: 6, gestureFallback: false }");
    expect(code).toContain(
      'typeInto(id("com.demo:id/search"), "京豆", { clear: false, submit: true, verify: false, timeout: 3000 });',
    );
    expect(code).toContain('dismissPopups(["跳过", "关闭"], { once: true, timeout: 600 });');
    expect(code).not.toContain("maxRounds: 5");
  });

  it("validates AutoJs6 6.8.1 native blocks in AI schema and round-trips via projection", () => {
    let project: Project = {
      id: "ai-native-681",
      name: "AI 原生积木",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [],
      modules: [],
    };
    for (const type of NATIVE_681_TYPES) {
      project = addBlockAtPath(project, [], type);
    }

    const projected = toAiProject(project);
    expect(projected.opaqueBlocks.size).toBe(0);
    expect(projected.project.root).toHaveLength(NATIVE_681_TYPES.length);

    const restored = restoreOpaqueBlocks(projected.project, projected.opaqueBlocks);
    expect(restored.root.map((b) => b.type)).toEqual([...NATIVE_681_TYPES]);

    const badBy = {
      ...projected.project,
      root: [{ id: "bad1", type: "smartClick", params: { by: "eval", value: "x" } }],
    };
    expect(aiProjectSchema.safeParse(badBy).success).toBe(false);

    const badVar = {
      ...projected.project,
      root: [{ id: "bad2", type: "scrollUntil", params: { varName: "a;alert(1)" } }],
    };
    expect(aiProjectSchema.safeParse(badVar).success).toBe(false);
  });
});
