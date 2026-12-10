import { describe, expect, it } from "vitest";
import {
  findDeviceInfoTool,
  findPluginTool,
  parseDevicePluginStatuses,
  parseDeviceSummary,
} from "../lib/mcp/device-info";
import type { McpTool } from "../lib/mcp/client";

const tool = (name: string): McpTool => ({ name, inputSchema: { type: "object" } });

describe("confirmed device_info plugin status parsing", () => {
  it("accepts explicit maps, list entries, and JSON text in MCP content", () => {
    expect(
      parseDevicePluginStatuses({ structuredContent: { plugins: { ocr: true, opencv: false } } }),
    ).toEqual({ ocr: "available", opencv: "missing" });
    expect(
      parseDevicePluginStatuses({
        plugins: [
          { name: "barcode", installed: true },
          { name: "flow", status: "disabled" },
        ],
      }),
    ).toEqual({ barcode: "available", flow: "missing" });
    expect(
      parseDevicePluginStatuses({
        content: [{ type: "text", text: JSON.stringify({ pluginStatuses: { yolo: "ready" } }) }],
      }),
    ).toEqual({ yolo: "available" });
  });

  it("accepts plugin-name arrays, aliases, and version-only entries", () => {
    expect(parseDevicePluginStatuses({ plugins: ["ocr", "barcode"] })).toEqual({
      ocr: "available",
      barcode: "available",
    });
    expect(parseDevicePluginStatuses({ plugins: { OCR: true, "opencv-plugin": true } })).toEqual({
      ocr: "available",
      opencv: "available",
    });
    expect(parseDevicePluginStatuses({ plugins: { yolo: { version: "1.2.0" } } })).toEqual({
      yolo: "available",
    });
  });

  it("ignores unrecognized names and ambiguous values instead of inferring availability", () => {
    expect(parseDevicePluginStatuses({ plugins: { ocr: "maybe", randomPlugin: true } })).toEqual(
      {},
    );
    expect(
      parseDevicePluginStatuses({ content: [{ type: "text", text: "plugin list unavailable" }] }),
    ).toEqual({});
    expect(parseDevicePluginStatuses({ plugins: { ocr: {} } })).toEqual({});
  });
});

describe("device summary", () => {
  it("extracts model, Android and battery fields from nested content", () => {
    const summary = parseDeviceSummary({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            model: "OnePlus 12",
            androidVersion: "16",
            sdkInt: 36,
            battery: { level: 81, charging: true },
            autoJsVersion: "6.8.1",
          }),
        },
      ],
    });
    expect(summary.model).toBe("OnePlus 12");
    expect(summary.android).toBe("16");
    expect(summary.sdk).toBe("36");
    expect(summary.battery).toBe("81");
    expect(summary.autoJs).toBe("6.8.1");
  });
});

describe("device tool discovery", () => {
  it("finds device-info tools across naming styles", () => {
    expect(findDeviceInfoTool([tool("device_info")])?.name).toBe("device_info");
    expect(findDeviceInfoTool([tool("getDeviceInfo")])?.name).toBe("getDeviceInfo");
    expect(findDeviceInfoTool([tool("deviceInformation")])?.name).toBe("deviceInformation");
    expect(findDeviceInfoTool([tool("device_screenshot")])).toBeUndefined();
  });

  it("finds plugin inventory tools", () => {
    expect(findPluginTool([tool("plugin_list")])?.name).toBe("plugin_list");
    expect(findPluginTool([tool("get_addons")])?.name).toBe("get_addons");
    expect(findPluginTool([tool("device_info")])).toBeUndefined();
  });
});
