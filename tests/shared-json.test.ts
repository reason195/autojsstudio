import { describe, expect, it } from "vitest";
import { formatJson, truncate } from "../lib/shared/json";

describe("shared JSON formatting", () => {
  it("pretty-prints values and handles undefined and circular references", () => {
    expect(formatJson({ ok: true })).toBe('{\n  "ok": true\n}');
    expect(formatJson(undefined)).toBe("undefined");

    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(formatJson(circular)).toBe("[object Object]");
  });

  it("truncates only when needed and marks the cut", () => {
    expect(truncate("short", 5)).toBe("short");
    expect(truncate("longer", 5)).toBe("longe\n…");
    expect(formatJson({ message: "hello" }, 8)).toBe('{\n  "mes\n…');
  });
});
