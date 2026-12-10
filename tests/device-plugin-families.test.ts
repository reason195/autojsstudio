import { describe, expect, it } from "vitest";

import { parseDevicePluginStatuses } from "../lib/mcp/device-info";
import { generateCode } from "../lib/autojs/codegen";
import { addBlockAtPath, LINEAR_EDITABLE_BLOCK_TYPES } from "../lib/studio/block-editor";
import type { Project } from "../lib/autojs/models";

describe("autojs6 bridge plugin families", () => {
  it("reads plugin families from a device_info tool result", () => {
    const info = {
      schema: "autojs6-bridge-device-info-v1",
      plugins: {
        families: [
          {
            id: "ocr",
            name: "ML Kit OCR, Paddle OCR or Rapid OCR",
            status: "available",
            plugins: [{ packageName: "io.example.mlkitocr", versionName: "1.0.5", enabled: true }],
          },
          { id: "barcode", name: "ML Kit Barcode", status: "available" },
          { id: "yolo", name: "YOLO", status: "missing" },
          { id: "pinyin", name: "Pinyin", status: "available" },
        ],
      },
    };
    const result = { content: [{ type: "text", text: JSON.stringify(info) }] };
    expect(parseDevicePluginStatuses(result)).toEqual({
      ocr: "available",
      barcode: "available",
      yolo: "missing",
    });
  });
});

describe("basic app automation blocks", () => {
  it("generates launch, wait, input, tap, toast and log code", () => {
    let project: Project = {
      id: "basic",
      name: "basic",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [],
      modules: [],
    };
    for (const type of [
      "launchApp",
      "waitForElement",
      "inputText",
      "clickPoint",
      "toast",
      "log",
    ] as const) {
      expect(LINEAR_EDITABLE_BLOCK_TYPES).toContain(type);
      project = addBlockAtPath(project, [], type);
    }
    const code = generateCode(project);
    expect(code).toContain('app.launch("com.android.settings")');
    expect(code).toContain('text("签到").findOne(5000)');
    expect(code).toContain('setText("hello")');
    expect(code).toContain("click(540, 1200);");
    expect(code).toContain('toast("运行到这里");');
    expect(code).toContain('console.log("step");');
  });
});
