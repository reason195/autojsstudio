export type PluginState = "available" | "missing" | "unknown";
export type PluginName = "ocr" | "opencv" | "barcode" | "yolo" | "flow" | "mail" | "docs";
export type DevicePlugins = Record<PluginName, PluginState>;

export const NATIVE_SELECTOR_BY = [
  "text",
  "desc",
  "content",
  "id",
  "textContains",
  "textMatch",
  "textMatches",
  "descContains",
  "descMatch",
  "descMatches",
  "contentContains",
  "contentMatch",
  "contentMatches",
  "idContains",
  "idMatch",
  "idMatches",
  "className",
  "classNameContains",
  "classNameMatch",
  "classNameMatches",
] as const;

export const TARGET_SELECTOR_BY = [
  "textContains",
  "text",
  "descContains",
  "desc",
  "content",
] as const;

export const SCROLL_DIRECTIONS = ["down", "up", "left", "right"] as const;
export const SCROLL_METHODS = ["action", "gesture"] as const;

export type NativeSelectorBy = (typeof NATIVE_SELECTOR_BY)[number];
export type TargetSelectorBy = (typeof TARGET_SELECTOR_BY)[number];
export type ScrollDirection = (typeof SCROLL_DIRECTIONS)[number];
export type ScrollMethod = (typeof SCROLL_METHODS)[number];

export const AI_BLOCK_TYPES = [
  "waitForAccessibility",
  "sleep",
  "keepAwake",
  "back",
  "home",
  "intent",
  "clickSelector",
  "swipe",
  "launchApp",
  "waitForElement",
  "inputText",
  "clickPoint",
  "toast",
  "log",
  "smartClick",
  "clickIfExists",
  "clickAny",
  "scrollUntil",
  "typeInto",
  "dismissPopups",
  "waitForStable",
  "waitForGone",
  "launchAndWait",
  "backUntil",
  "backToApp",
  "toggleNode",
  "selectClick",
  "ocr",
  "findColor",
  "findMultiColors",
  "barcodeDetectAll",
  "yoloDetect",
  "if",
  "forOf",
  "whileGuard",
  "tryCatch",
  "flow",
  "mailSend",
] as const;

export const ALL_BLOCK_TYPES = [...AI_BLOCK_TYPES, "rawJs"] as const;

export type AiBlockType = (typeof AI_BLOCK_TYPES)[number];
export type BlockType = (typeof ALL_BLOCK_TYPES)[number];

export interface Block {
  id: string;
  type: BlockType;
  params?: Record<string, string | number | boolean | undefined>;
  body?: Block[];
  else?: Block[];
  catch?: Block[];
}

export interface ProjectModule {
  name: string;
  params?: string[];
  blocks: Block[];
}

export interface Project {
  id: string;
  name: string;
  targetVersion: "6.8.0+";
  runtime: "Rhino 2.0.0-SNAPSHOT";
  root: Block[];
  modules: ProjectModule[];
}

export type DeviceRunResult = {
  ok: boolean;
  text: string;
  elapsedMs?: number;
};

export interface Diagnostic {
  severity: "ERROR" | "WARN";
  code: string;
  message: string;
  line?: number;
  fix?: string;
}

export const emptyPlugins: DevicePlugins = {
  ocr: "unknown",
  opencv: "unknown",
  barcode: "unknown",
  yolo: "unknown",
  flow: "unknown",
  mail: "unknown",
  docs: "unknown",
};
