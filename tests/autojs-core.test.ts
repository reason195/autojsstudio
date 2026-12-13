import { describe, expect, it } from "vitest";
import { generateCode, generateCodeWithMap } from "../lib/autojs/codegen";
import { diagnoseScript } from "../lib/autojs/diagnose";
import { emptyPlugins } from "../lib/autojs/models";
import { sampleProject } from "../lib/studio/sample-project";

describe("AutoJs6 code generator", () => {
  it("emits strict 6.8+ syntax and recycles OCR screenshot", () => {
    const code = generateCode(sampleProject);
    expect(code).toContain('"use strict"');
    expect(code).toContain("ocr.rapid.recognizeText");
    expect(code).toContain("image_read_timer.recycle()");
    expect(code).toContain("auto.waitFor()");
    expect(code).not.toMatch(/const\s+\w+\s*=.*\n\s*\w+\s*=/);
  });
  it("uses the documented Flow click chain and recycles YOLO screenshots", () => {
    const code = generateCode({
      ...sampleProject,
      root: [
        { id: "flow-check", type: "flow" },
        { id: "vision-check", type: "yoloDetect" },
      ],
    });
    expect(code).toContain('flow.wait("签到", 5000).click()');
    expect(code).not.toContain("smartClick()");
    expect(code).toContain("image_vision_check.recycle()");
  });
  it("maps 1-based line ranges for root and nested blocks while matching generateCode", () => {
    const project = {
      ...sampleProject,
      root: [
        { id: "w1", type: "waitForAccessibility" as const },
        {
          id: "branch-1",
          type: "if" as const,
          params: { condition: "ready" },
          body: [{ id: "inner-sleep", type: "sleep" as const, params: { ms: 800 } }],
          else: [{ id: "inner-back", type: "back" as const }],
        },
      ],
    };
    const { code, blockRanges } = generateCodeWithMap(project);
    expect(code).toBe(generateCode(project));
    const lines = code.split("\n");
    expect(lines[blockRanges["w1"].startLine - 1]).toContain("auto.waitFor();");
    expect(blockRanges["w1"].startLine).toBe(blockRanges["w1"].endLine);

    expect(lines[blockRanges["branch-1"].startLine - 1]).toContain("if (ready) {");
    expect(lines[blockRanges["branch-1"].endLine - 1].trim()).toBe("}");
    expect(lines[blockRanges["inner-sleep"].startLine - 1]).toContain("sleep(800);");
    expect(lines[blockRanges["inner-back"].startLine - 1]).toContain("back();");
    expect(blockRanges["inner-sleep"].startLine).toBeGreaterThan(blockRanges["branch-1"].startLine);
    expect(blockRanges["inner-back"].endLine).toBeLessThan(blockRanges["branch-1"].endLine);
  });
});

describe("AutoJs6 diagnostics", () => {
  it("runs scope and resource analysis on the actual generated project script", () => {
    const items = diagnoseScript(generateCode(sampleProject), emptyPlugins);
    expect(items.some((x) => x.code === "SCOPE_ANALYSIS_LIMIT")).toBe(false);
    expect(items.some((x) => x.code === "UNDEFINED_IDENTIFIER")).toBe(false);
    expect(items.some((x) => x.code === "IMAGE_LEAK")).toBe(false);
  });
  it("reports const reassignment and unguarded loops", () => {
    const items = diagnoseScript(
      "const count = 1;\ncount = 2;\nwhile (true) { work(); }",
      emptyPlugins,
    );
    expect(items.some((x) => x.code === "CONST_REASSIGN" && x.severity === "ERROR")).toBe(true);
    expect(items.some((x) => x.code === "LOOP_GUARD")).toBe(true);
  });
  it("resolves nested lexical scopes and function parameters without shadowing false positives", () => {
    const items = diagnoseScript(
      "const value = 1; function read(value) { value = 2; return value; } { let local = 3; log(local); } log(value);",
      emptyPlugins,
    );
    expect(items.some((x) => x.code === "CONST_REASSIGN")).toBe(false);
    expect(items.some((x) => x.code === "UNDECLARED_ASSIGNMENT")).toBe(false);
    expect(items.some((x) => x.code === "UNDEFINED_IDENTIFIER")).toBe(false);
  });
  it("resolves closure captures and reports a const write inside a closure", () => {
    const valid = diagnoseScript(
      "function make() { let count = 0; return () => ++count; } make()();",
      emptyPlugins,
    );
    expect(valid.some((x) => x.code === "UNDEFINED_IDENTIFIER")).toBe(false);
    expect(valid.some((x) => x.code === "CONST_REASSIGN")).toBe(false);
    const invalid = diagnoseScript(
      "function make() { const fixed = 1; return () => fixed++; } make()();",
      emptyPlugins,
    );
    expect(invalid.some((x) => x.code === "CONST_REASSIGN")).toBe(true);
  });
  it("reports unresolved reads but ignores object keys, property names, strings, and typeof guards", () => {
    const items = diagnoseScript(
      'const message = "mystery"; const item = { mystery: 1 }; item.value; typeof optionalGlobal; missingValue;',
      emptyPlugins,
    );
    expect(items.filter((x) => x.code === "UNDEFINED_IDENTIFIER")).toHaveLength(1);
    expect(items.find((x) => x.code === "UNDEFINED_IDENTIFIER")?.message).toContain("missingValue");
  });
  it("recognizes bounded loops and distinguishes yielding from a proven exit", () => {
    const bounded = diagnoseScript("for (let i = 0; i < 5; i++) work(i);", emptyPlugins);
    expect(bounded.some((x) => x.code === "LOOP_GUARD")).toBe(false);
    const yieldingInfinite = diagnoseScript("while (true) { sleep(100); }", emptyPlugins);
    expect(yieldingInfinite.some((x) => x.code === "LOOP_NEVER_EXITS")).toBe(true);
    expect(yieldingInfinite.some((x) => x.code === "LOOP_GUARD")).toBe(false);
  });
  it("detects literal-true for and do-while loops without proven exits", () => {
    for (const source of ["for (; true;) work();", "do { work(); } while (1);"]) {
      const items = diagnoseScript(source, emptyPlugins);
      expect(items.some((x) => x.code === "LOOP_NEVER_EXITS")).toBe(true);
    }
    const exiting = diagnoseScript("do { break; } while (true);", emptyPlugins);
    expect(exiting.some((x) => x.code === "LOOP_NEVER_EXITS")).toBe(false);
  });
  it("does not treat a nested-loop break as an exit from an outer infinite loop", () => {
    const items = diagnoseScript("while (true) { while (ready) { break; } }", emptyPlugins);
    expect(items.some((x) => x.code === "LOOP_NEVER_EXITS")).toBe(true);
  });
  it("keeps continue paths and loop-body counter resets from proving a loop safe", () => {
    const continued = diagnoseScript("while (true) { if (ready) continue; break; }", emptyPlugins);
    expect(continued.some((x) => x.code === "LOOP_NEVER_EXITS")).toBe(true);
    const reset = diagnoseScript("for (let i = 0; i < 5; i++) { i = 0; }", emptyPlugins);
    expect(reset.some((x) => x.code === "LOOP_GUARD")).toBe(true);
  });
  it("accepts branches that all leave an infinite loop and reports unreachable code", () => {
    const items = diagnoseScript(
      "function work() { while (true) { if (done) break; else return; } return; log('never'); }",
      emptyPlugins,
    );
    expect(items.some((x) => x.code === "LOOP_NEVER_EXITS")).toBe(false);
    expect(items.some((x) => x.code === "UNREACHABLE_CODE")).toBe(true);
  });
  it("reports parser errors rather than silently running text heuristics", () => {
    const items = diagnoseScript("const value = ;", emptyPlugins);
    expect(items).toHaveLength(1);
    expect(items[0].code).toBe("JS_PARSE_ERROR");
    expect(items[0].severity).toBe("ERROR");
  });
  it("reports unknown optional plugin dependencies", () => {
    const items = diagnoseScript(
      "// plugins\nocr.rapid.recognizeText(images.captureScreen());\nbarcode.detectAll();\ndocs.open('x');",
      emptyPlugins,
    );
    expect(items.filter((x) => x.code === "PLUGIN_UNKNOWN").length).toBeGreaterThanOrEqual(2);
    expect(items.find((x) => x.code === "PLUGIN_UNKNOWN" && x.line === 2)).toBeTruthy();
    expect(items.some((x) => x.code === "PLUGIN_UNKNOWN" && x.message.includes("Docs API"))).toBe(
      true,
    );
  });
  it("does not treat a local variable named like an optional plugin as a device dependency", () => {
    const items = diagnoseScript("const ocr = { run() {} }; ocr.run();", emptyPlugins);
    expect(items.some((x) => x.code === "PLUGIN_UNKNOWN" || x.code === "PLUGIN_MISSING")).toBe(
      false,
    );
  });
  it("accepts resource cleanup", () => {
    const items = diagnoseScript(
      "const img = images.captureScreen(); try { use(img); } finally { img.recycle(); }",
      emptyPlugins,
    );
    expect(items.some((x) => x.code === "IMAGE_LEAK")).toBe(false);
  });
  it("tracks images assigned after a let declaration", () => {
    const items = diagnoseScript(
      "let img; img = images.captureScreen(); try { use(img); } finally { img.recycle(); }",
      emptyPlugins,
    );
    expect(items.some((x) => x.code === "IMAGE_LEAK")).toBe(false);
  });
  it("reports an image allocation overwritten before that instance is recycled", () => {
    const items = diagnoseScript(
      "let img; img = images.captureScreen(); img = images.captureScreen(); img.recycle();",
      emptyPlugins,
    );
    expect(items.filter((x) => x.code === "IMAGE_LEAK")).toHaveLength(1);
    expect(items.find((x) => x.code === "IMAGE_LEAK")?.message).toContain("旧图像");
  });
  it("accepts unconditional normal-path recycle and rejects conditional branch cleanup", () => {
    const safe = diagnoseScript(
      "const img = images.captureScreen(); use(img); img.recycle();",
      emptyPlugins,
    );
    expect(safe.some((x) => x.code === "IMAGE_LEAK")).toBe(false);
    const unsafe = diagnoseScript(
      "const img = images.captureScreen(); if (keep) use(img); else img.recycle();",
      emptyPlugins,
    );
    expect(unsafe.some((x) => x.code === "IMAGE_LEAK")).toBe(true);
  });
  it("flags returns and throws that bypass cleanup, but accepts cleanup in finally", () => {
    const earlyReturn = diagnoseScript(
      "function work() { const img = images.captureScreen(); if (missingCondition) return; img.recycle(); }",
      emptyPlugins,
    );
    expect(earlyReturn.some((x) => x.code === "IMAGE_LEAK")).toBe(true);
    const throwCatch = diagnoseScript(
      "const img = images.captureScreen(); try { throw new Error(); } catch (e) { img.recycle(); }",
      emptyPlugins,
    );
    expect(throwCatch.some((x) => x.code === "IMAGE_LEAK")).toBe(true);
    const finallyRelease = diagnoseScript(
      "const img = images.captureScreen(); try { if (bad) throw new Error(); return img; } finally { img.recycle(); }",
      emptyPlugins,
    );
    expect(finallyRelease.some((x) => x.code === "IMAGE_LEAK")).toBe(false);
  });
  it("does not accept a shadowed variable's recycle call as the image cleanup", () => {
    const items = diagnoseScript(
      "const img = images.captureScreen(); { const img = { recycle() {} }; img.recycle(); }",
      emptyPlugins,
    );
    expect(items.some((x) => x.code === "IMAGE_LEAK")).toBe(true);
  });
  it("injects auto.waitFor and __ensureScreenCapture only when needed and avoids null recycle crash", () => {
    const httpOnly = generateCode({
      id: "http-only",
      name: "http-only",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [{ id: "l1", type: "log", params: { message: "hello" } }],
      modules: [],
    });
    expect(httpOnly).toContain("function main()");
    expect(httpOnly).not.toContain("async function main()");
    expect(httpOnly).not.toContain("auto.waitFor()");
    expect(httpOnly).not.toContain("__ensureScreenCapture");

    const uiAndOcr = generateCode({
      id: "ui-ocr",
      name: "ui-ocr",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [
        { id: "c1", type: "clickSelector", params: { text: "签到", timeout: 2000 } },
        { id: "o1", type: "ocr", params: { engine: "rapid" } },
      ],
      modules: [],
    });
    expect(uiAndOcr).toContain("if (!auto.service) auto.waitFor();");
    expect(uiAndOcr).toContain("__ensureScreenCapture()");
    expect(uiAndOcr).toContain("if (image_o1) image_o1.recycle();");
    const diags = diagnoseScript(uiAndOcr, { ...emptyPlugins, ocr: "available" });
    expect(diags.some((x) => x.code === "IMAGE_LEAK")).toBe(false);
    expect(diags.some((x) => x.severity === "ERROR")).toBe(false);

    const asyncRaw = generateCode({
      id: "async-raw",
      name: "async-raw",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [
        {
          id: "r1",
          type: "rawJs",
          params: { code: "const v = await Promise.resolve(1); console.log(v);" },
        },
      ],
      modules: [],
    });
    expect(asyncRaw).toContain("async function main()");
    expect(asyncRaw).toContain("main().catch");

    const commentAwaitRaw = generateCode({
      id: "comment-await",
      name: "comment-await",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [
        {
          id: "r1",
          type: "rawJs",
          params: { code: '// await in comment\nconsole.log("await in string");' },
        },
      ],
      modules: [],
    });
    expect(commentAwaitRaw).toContain("function main()");
    expect(commentAwaitRaw).not.toContain("async function main()");

    const smartTapRaw = generateCode({
      id: "smart-tap",
      name: "smart-tap",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [{ id: "r1", type: "rawJs", params: { code: '__smartTapImage("签到", 0.5, 0.5);' } }],
      modules: [],
    });
    expect(smartTapRaw).toContain("__ensureScreenCapture()");
  });
});
