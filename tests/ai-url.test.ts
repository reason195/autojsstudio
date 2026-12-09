import { describe, expect, it } from "vitest";
import { normalizeAiBaseUrl } from "../lib/autojs/ai-url";

describe("AI endpoint URL normalization and transport policy", () => {
  it("normalizes HTTPS cloud endpoints and trims trailing slashes", () => {
    expect(
      normalizeAiBaseUrl("  https://api.example.com/v1///  ", "openai-compatible"),
    ).toBe("https://api.example.com/v1");
  });

  it("rejects HTTP for cloud openai-compatible providers", () => {
    expect(() =>
      normalizeAiBaseUrl("http://127.0.0.1:11434/v1", "openai-compatible"),
    ).toThrow(/HTTPS/);
    expect(() =>
      normalizeAiBaseUrl("http://api.example.com/v1", "openai-compatible"),
    ).toThrow(/HTTPS/);
  });

  it("allows HTTP only for loopback and RFC1918 private hosts on local providers", () => {
    expect(
      normalizeAiBaseUrl("http://localhost:11434/v1/", "local-openai-compatible"),
    ).toBe("http://localhost:11434/v1");
    expect(
      normalizeAiBaseUrl("http://127.0.0.1:3425/v1", "local-openai-compatible"),
    ).toBe("http://127.0.0.1:3425/v1");
    expect(
      normalizeAiBaseUrl("http://10.0.2.2:11434/v1", "local-openai-compatible"),
    ).toBe("http://10.0.2.2:11434/v1");
    expect(
      normalizeAiBaseUrl("http://192.168.1.20:8080/v1", "local-openai-compatible"),
    ).toBe("http://192.168.1.20:8080/v1");
    expect(
      normalizeAiBaseUrl("http://172.16.0.5:8080/v1", "local-openai-compatible"),
    ).toBe("http://172.16.0.5:8080/v1");
    expect(
      normalizeAiBaseUrl("http://172.31.255.10:8080/v1", "local-openai-compatible"),
    ).toBe("http://172.31.255.10:8080/v1");
    expect(
      normalizeAiBaseUrl("http://macbook.local:11434/v1", "local-openai-compatible"),
    ).toBe("http://macbook.local:11434/v1");

    // Non-private 172.x and public hosts must still require HTTPS
    expect(() =>
      normalizeAiBaseUrl("http://172.15.0.1:8080/v1", "local-openai-compatible"),
    ).toThrow(/HTTPS/);
    expect(() =>
      normalizeAiBaseUrl("http://172.32.0.1:8080/v1", "local-openai-compatible"),
    ).toThrow(/HTTPS/);
    expect(() =>
      normalizeAiBaseUrl("http://example.com/v1", "local-openai-compatible"),
    ).toThrow(/HTTPS/);
  });

  it("rejects malformed URLs and embedded credentials", () => {
    expect(() =>
      normalizeAiBaseUrl("not-a-url", "openai-compatible"),
    ).toThrow(/完整的 API 地址/);
    expect(() =>
      normalizeAiBaseUrl("https://user:pass@api.example.com/v1", "openai-compatible"),
    ).toThrow(/账号或密码/);
    expect(() =>
      normalizeAiBaseUrl("https://token@api.example.com/v1", "openai-compatible"),
    ).toThrow(/账号或密码/);
  });
});
