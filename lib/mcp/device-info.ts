import type { PluginName, PluginState } from "../autojs/models";
import { isRecord } from "../shared/guards";
import type { McpTool } from "./client";

export const devicePluginNames: readonly PluginName[] = [
  "ocr",
  "opencv",
  "barcode",
  "yolo",
  "flow",
  "mail",
  "docs",
];

const PLUGIN_ALIASES: Record<PluginName, string[]> = {
  ocr: ["ocr", "ocrplugin", "mlkitocr", "textrecognition"],
  opencv: ["opencv", "opencvplugin", "cvplugin"],
  barcode: ["barcode", "barcodeplugin", "zxing", "qrcodeplugin"],
  yolo: ["yolo", "yoloplugin", "onnx", "onnxplugin"],
  flow: ["flow", "flowplugin", "automator", "automationplugin"],
  mail: ["mail", "mailplugin", "email", "emailplugin"],
  docs: ["docs", "docsplugin", "document", "documentplugin"],
};

export type ParsedPluginStatuses = Partial<Record<PluginName, Exclude<PluginState, "unknown">>>;

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pluginForKey(key: string): PluginName | undefined {
  const normalized = normalizeKey(key);
  for (const name of devicePluginNames) {
    if (PLUGIN_ALIASES[name].some((alias) => normalized === normalizeKey(alias))) return name;
  }
  return undefined;
}

function normalizeState(value: unknown): Exclude<PluginState, "unknown"> | undefined {
  if (typeof value === "boolean") return value ? "available" : "missing";
  if (typeof value === "string") {
    const state = value
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
    if (
      [
        "available",
        "installed",
        "ready",
        "enabled",
        "active",
        "present",
        "ok",
        "loaded",
        "true",
      ].includes(state)
    )
      return "available";
    if (
      [
        "missing",
        "not_installed",
        "uninstalled",
        "disabled",
        "absent",
        "unavailable",
        "not_found",
        "none",
        "false",
      ].includes(state)
    )
      return "missing";
    return undefined;
  }
  if (isRecord(value)) {
    for (const key of ["available", "installed", "enabled", "present", "loaded"]) {
      if (typeof value[key] === "boolean") return value[key] ? "available" : "missing";
    }
    for (const key of ["status", "state", "availability"]) {
      if (typeof value[key] === "string") return normalizeState(value[key]);
    }
    // A record that carries a version or install path and no negative flag is available.
    if (typeof value.version === "string" || typeof value.path === "string") return "available";
  }
  return undefined;
}

function parseJsonString(value: string): unknown | undefined {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Parse only explicit, recognized plugin inventory fields from a device_info
 * or plugin-list result. Never infer "missing" for plugins that are simply
 * absent from the response.
 */
export function parseDevicePluginStatuses(value: unknown): ParsedPluginStatuses {
  const statuses: ParsedPluginStatuses = {};
  const visited = new Set<unknown>();
  const visit = (node: unknown, depth: number): void => {
    if (depth > 8 || node === null || node === undefined || visited.has(node)) return;
    if (typeof node === "string") {
      const parsed = parseJsonString(node);
      if (parsed !== undefined) visit(parsed, depth + 1);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        if (typeof item === "string") {
          const plugin = pluginForKey(item);
          if (plugin) statuses[plugin] = "available";
        }
        visit(item, depth + 1);
      }
      return;
    }
    if (!isRecord(node)) return;
    visited.add(node);

    for (const [key, child] of Object.entries(node)) {
      const plugin = pluginForKey(key);
      if (plugin) {
        const state = normalizeState(child);
        if (state) statuses[plugin] = state;
      }
    }

    // Bridges such as autojs6-bridge report families: { id: "ocr", name: "ML Kit OCR, ...", status }.
    // Prefer the short id; fall back to the display name.
    const entryPlugin = [node.id, node.plugin, node.pluginName, node.name]
      .filter((item): item is string => typeof item === "string")
      .map(pluginForKey)
      .find((item): item is PluginName => Boolean(item));
    if (entryPlugin) {
      const state = normalizeState(node);
      // A plugin entry with no explicit status but a version is still installed.
      statuses[entryPlugin] =
        state ?? (typeof node.version === "string" ? "available" : statuses[entryPlugin]);
    }

    for (const key of [
      "plugins",
      "families",
      "plugin",
      "pluginStatus",
      "pluginStatuses",
      "pluginInventory",
      "inventory",
      "extensions",
      "addons",
      "structuredContent",
      "content",
      "text",
      "data",
      "result",
      "device",
      "info",
    ]) {
      if (Object.prototype.hasOwnProperty.call(node, key)) visit(node[key], depth + 1);
    }
  };
  visit(value, 0);
  return statuses;
}

/** Find a read-only device-info tool regardless of naming style. */
export function findDeviceInfoTool(tools: McpTool[]): McpTool | undefined {
  return tools.find((tool) => {
    const key = normalizeKey(tool.name);
    return (
      key === "deviceinfo" ||
      key === "getdeviceinfo" ||
      key === "deviceinformation" ||
      key === "systeminfo" ||
      (key.includes("device") && (key.includes("info") || key.includes("status")))
    );
  });
}

/** Find a plugin/addon inventory tool when the bridge exposes one. */
export function findPluginTool(tools: McpTool[]): McpTool | undefined {
  return tools.find((tool) => {
    const key = normalizeKey(tool.name);
    return key.includes("plugin") || key.includes("addon") || key.includes("extensioninventory");
  });
}

export function parseToolResultText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part;
        if (isRecord(part) && typeof part.text === "string") return part.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (isRecord(value)) {
    if (typeof value.text === "string") return value.text;
    if (Array.isArray(value.content)) return parseToolResultText(value.content);
  }
  return "";
}

export type DeviceSummary = {
  model?: string;
  android?: string;
  sdk?: string;
  battery?: string;
  charging?: string;
  autoJs?: string;
  accessibility?: string;
};

function collectStrings(value: unknown, depth = 0): Record<string, unknown> {
  if (depth > 8 || value === null || value === undefined) return {};
  if (typeof value === "string") {
    const parsed = parseJsonString(value);
    return parsed === undefined ? {} : collectStrings(parsed, depth + 1);
  }
  if (Array.isArray(value)) {
    return value.reduce<Record<string, unknown>>(
      (acc, item) => ({ ...acc, ...collectStrings(item, depth + 1) }),
      {},
    );
  }
  if (!isRecord(value)) return {};
  let result: Record<string, unknown> = { ...value };
  for (const child of Object.values(value)) {
    if (isRecord(child) || Array.isArray(child) || typeof child === "string") {
      result = { ...result, ...collectStrings(child, depth + 1) };
    }
  }
  return result;
}

function firstString(map: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    for (const [mapKey, value] of Object.entries(map)) {
      if (normalizeKey(mapKey) !== normalizeKey(key)) continue;
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }
  }
  return undefined;
}

/** Extract a readable device summary from a device_info style result. */
export function parseDeviceSummary(value: unknown): DeviceSummary {
  const map = collectStrings(value);
  return {
    model: firstString(map, ["model", "deviceModel", "product", "deviceName"]),
    android: firstString(map, ["androidVersion", "android", "release", "osVersion"]),
    sdk: firstString(map, ["sdk", "sdkInt", "apiLevel", "api"]),
    battery: firstString(map, ["battery", "batteryLevel", "batteryPercent", "level"]),
    charging: firstString(map, ["charging", "isCharging", "chargeStatus"]),
    autoJs: firstString(map, ["autoJsVersion", "autojs", "appVersion", "versionName"]),
    accessibility: firstString(map, ["accessibility", "accessibilityService", "a11y"]),
  };
}
