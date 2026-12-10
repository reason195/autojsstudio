import { describe, expect, it } from "vitest";
import type { McpTool, SimpleSchemaField } from "../lib/mcp/client";
import {
  buildJsonFromForm,
  defaultArguments,
  extractFormDraft,
  isMultilineStringField,
  parseJsonObjectSafe,
} from "../lib/mcp/tool-form";

const fields: SimpleSchemaField[] = [
  { name: "title", type: "string", required: true },
  { name: "note", type: "string", required: false },
  { name: "count", type: "integer", required: true },
  { name: "ratio", type: "number", required: false },
  { name: "enabled", type: "boolean", required: false },
  { name: "mode", type: "enum", required: true, enumValues: ["auto", "manual", 2] },
];

describe("MCP tool form conversion", () => {
  it("uses schema defaults and creates required empty values only", () => {
    const tool: McpTool = {
      name: "example",
      inputSchema: {
        properties: {
          title: { type: "string" },
          count: { type: "integer" },
          enabled: { type: "boolean", default: true },
          optional: { type: "string" },
          items: { type: "array" },
          options: { type: "object" },
        },
        required: ["title", "count", "items", "options"],
      },
    };

    expect(defaultArguments(tool)).toEqual({
      title: "",
      count: 0,
      enabled: true,
      items: [],
      options: {},
    });
  });

  it("round-trips scalar controls and normalizes numeric and enum values", () => {
    const draft = extractFormDraft(
      { title: "demo", count: 3, ratio: 0.5, enabled: true, mode: 2 },
      fields,
    );
    expect(draft).toEqual({
      title: "demo",
      note: "",
      count: "3",
      ratio: "0.5",
      enabled: true,
      mode: "2",
    });

    expect(buildJsonFromForm({}, fields, { ...draft, count: "3.6", mode: "2" })).toEqual({
      title: "demo",
      count: 4,
      ratio: 0.5,
      enabled: true,
      mode: 2,
    });
  });

  it("removes empty optional fields, supplies required blanks, and preserves invalid input", () => {
    expect(
      buildJsonFromForm({ ratio: 2, note: "old" }, fields, {
        title: "",
        note: "",
        count: "",
        ratio: "",
        enabled: false,
        mode: "auto",
      }),
    ).toEqual({ title: "", count: 0, enabled: false, mode: "auto" });

    expect(
      buildJsonFromForm({ ratio: 2 }, fields, {
        title: "demo",
        note: "",
        count: "1",
        ratio: "not-a-number",
        enabled: false,
        mode: "manual",
      }).ratio,
    ).toBe(2);
  });

  it("accepts only JSON objects and identifies long-text controls", () => {
    expect(parseJsonObjectSafe('{"text":"ok"}')).toEqual({ text: "ok" });
    expect(parseJsonObjectSafe("[]")).toBeNull();
    expect(parseJsonObjectSafe("null")).toBeNull();
    expect(parseJsonObjectSafe("{")).toBeNull();
    expect(isMultilineStringField("sourceCode")).toBe(true);
    expect(isMultilineStringField("timeout")).toBe(false);
  });
});
