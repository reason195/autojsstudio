import type { PluginName, PluginState } from "../autojs/models";

export const devicePluginNames: readonly PluginName[] = [
  "ocr",
  "opencv",
  "barcode",
  "yolo",
  "flow",
  "mail",
  "docs",
];

export type ParsedPluginStatuses = Partial<Record<PluginName, Exclude<PluginState, "unknown">>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeState(value: unknown): Exclude<PluginState, "unknown"> | undefined {
  if (typeof value === "boolean") return value ? "available" : "missing";
  if (typeof value === "string") {
    const state = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (["available", "installed", "ready", "enabled", "active", "present"].includes(state)) return "available";
    if (["missing", "not_installed", "uninstalled", "disabled", "absent", "unavailable"].includes(state)) return "missing";
  }
  if (isRecord(value)) {
    for (const key of ["available", "installed", "enabled", "present"]) {
      if (typeof value[key] === "boolean") return value[key] ? "available" : "missing";
    }
    if (typeof value.status === "string") return normalizeState(value.status);
    if (typeof value.state === "string") return normalizeState(value.state);
  }
  return undefined;
}

function parseJsonString(value: string): unknown | undefined {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

/** Parse only explicit, recognized plugin inventory fields from a confirmed device_info result. */
export function parseDevicePluginStatuses(value: unknown): ParsedPluginStatuses {
  const statuses: ParsedPluginStatuses = {};
  const visited = new Set<unknown>();
  const visit = (node: unknown, depth: number): void => {
    if (depth > 5 || node === null || node === undefined || visited.has(node)) return;
    if (typeof node === "string") {
      const parsed = parseJsonString(node);
      if (parsed !== undefined) visit(parsed, depth + 1);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (!isRecord(node)) return;
    visited.add(node);

    for (const plugin of devicePluginNames) {
      if (Object.prototype.hasOwnProperty.call(node, plugin)) {
        const state = normalizeState(node[plugin]);
        if (state) statuses[plugin] = state;
      }
    }

    const entryName = node.name ?? node.id ?? node.plugin;
    if (typeof entryName === "string" && (devicePluginNames as readonly string[]).includes(entryName)) {
      const state = normalizeState(node);
      if (state) statuses[entryName as PluginName] = state;
    }

    for (const key of ["plugins", "plugin", "pluginStatus", "pluginStatuses", "inventory", "structuredContent", "content", "text", "data", "result"]) {
      if (Object.prototype.hasOwnProperty.call(node, key)) visit(node[key], depth + 1);
    }
  };
  visit(value, 0);
  return statuses;
}
