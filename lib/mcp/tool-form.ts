import { isRecord } from "../shared/guards";
import type { McpTool, SimpleSchemaField } from "./client";

/** Raw form-control values keyed by field name. */
export type FormDraft = Record<string, string | boolean>;

export function defaultArguments(tool: McpTool): Record<string, unknown> {
  const schema = tool.inputSchema;
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((item): item is string => typeof item === "string")
    : [];
  const result: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(properties)) {
    if (!isRecord(raw)) continue;
    if (raw.default !== undefined) {
      result[key] = raw.default;
      continue;
    }
    if (!required.includes(key)) continue;
    if (raw.type === "string") result[key] = "";
    else if (raw.type === "integer" || raw.type === "number") result[key] = 0;
    else if (raw.type === "boolean") result[key] = false;
    else if (raw.type === "array") result[key] = [];
    else if (raw.type === "object") result[key] = {};
  }
  return result;
}

export function isMultilineStringField(name: string): boolean {
  return /(?:script|code|content|source|body|text|message|html)/i.test(name);
}

export function parseJsonObjectSafe(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function buildJsonFromForm(
  base: Record<string, unknown>,
  fields: SimpleSchemaField[],
  draft: FormDraft,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...base };
  for (const field of fields) {
    const raw = draft[field.name];
    if (field.type === "boolean") {
      if (typeof raw === "boolean") {
        next[field.name] = raw;
      } else if (field.required) {
        next[field.name] = false;
      } else {
        delete next[field.name];
      }
      continue;
    }

    const text = typeof raw === "string" ? raw : "";
    if (field.type === "number" || field.type === "integer") {
      if (text.trim() === "") {
        if (field.required) next[field.name] = 0;
        else delete next[field.name];
      } else {
        const parsed = Number(text);
        if (Number.isFinite(parsed)) {
          next[field.name] = field.type === "integer" ? Math.round(parsed) : parsed;
        }
      }
      continue;
    }

    if (field.type === "enum") {
      if (text === "" && !field.required) {
        delete next[field.name];
      } else {
        const matched = field.enumValues?.find((val) => String(val) === text);
        next[field.name] = matched !== undefined ? matched : text;
      }
      continue;
    }

    // string
    if (text === "" && !field.required && field.defaultValue === undefined) {
      delete next[field.name];
    } else {
      next[field.name] = text;
    }
  }
  return next;
}

export function extractFormDraft(
  source: Record<string, unknown>,
  fields: SimpleSchemaField[],
): FormDraft {
  const draft: FormDraft = {};
  for (const field of fields) {
    const value = source[field.name] ?? field.defaultValue;
    if (field.type === "boolean") {
      draft[field.name] = Boolean(value);
    } else if (value === undefined || value === null) {
      draft[field.name] = "";
    } else {
      draft[field.name] = String(value);
    }
  }
  return draft;
}
