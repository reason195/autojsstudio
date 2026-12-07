import { describe, expect, it } from "vitest";
import { generateCode } from "../lib/autojs/codegen";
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
});

describe("AutoJs6 diagnostics", () => {
  it("reports const reassignment and unguarded loops", () => {
    const items = diagnoseScript(
      "const count = 1;\ncount = 2;\nwhile (true) { work(); }",
      emptyPlugins,
    );
    expect(
      items.some((x) => x.code === "CONST_REASSIGN" && x.severity === "ERROR"),
    ).toBe(true);
    expect(items.some((x) => x.code === "LOOP_GUARD")).toBe(true);
  });
  it("reports unknown optional plugin dependencies", () => {
    const items = diagnoseScript(
      "// plugins\nocr.rapid.recognizeText(images.captureScreen());\nbarcode.detectAll();\ndocs.open('x');",
      emptyPlugins,
    );
    expect(
      items.filter((x) => x.code === "PLUGIN_UNKNOWN").length,
    ).toBeGreaterThanOrEqual(2);
    expect(items.find((x) => x.code === "PLUGIN_UNKNOWN" && x.line === 2)).toBeTruthy();
    expect(items.some((x) => x.code === "PLUGIN_UNKNOWN" && x.message.includes("Docs API"))).toBe(true);
  });
  it("accepts resource cleanup", () => {
    const items = diagnoseScript(
      "const img = images.captureScreen(); try { use(img); } finally { img.recycle(); }",
      emptyPlugins,
    );
    expect(items.some((x) => x.code === "IMAGE_LEAK")).toBe(false);
  });
});
