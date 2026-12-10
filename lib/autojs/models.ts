export type PluginState = "available" | "missing" | "unknown";
export type PluginName = "ocr" | "opencv" | "barcode" | "yolo" | "flow" | "mail" | "docs";
export type DevicePlugins = Record<PluginName, PluginState>;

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
