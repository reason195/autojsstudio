import { describe, expect, it } from "vitest";
import { parseDevicePluginStatuses } from "../lib/mcp/device-info";

describe("confirmed device_info plugin status parsing", () => {
  it("accepts explicit maps, list entries, and JSON text in MCP content", () => {
    expect(parseDevicePluginStatuses({ structuredContent: { plugins: { ocr: true, opencv: false } } })).toEqual({ ocr: "available", opencv: "missing" });
    expect(parseDevicePluginStatuses({ plugins: [{ name: "barcode", installed: true }, { name: "flow", status: "disabled" }] })).toEqual({ barcode: "available", flow: "missing" });
    expect(parseDevicePluginStatuses({ content: [{ type: "text", text: JSON.stringify({ pluginStatuses: { yolo: "ready" } }) }] })).toEqual({ yolo: "available" });
  });

  it("ignores unrecognized names and ambiguous values instead of inferring availability", () => {
    expect(parseDevicePluginStatuses({ plugins: { ocr: "maybe", randomPlugin: true } })).toEqual({});
    expect(parseDevicePluginStatuses({ content: [{ type: "text", text: "plugin list unavailable" }] })).toEqual({});
  });
});
