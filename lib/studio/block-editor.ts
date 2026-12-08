import type { Block, BlockType, Project } from "../autojs/models";
import { cloneProject } from "./project-store";

export type BlockSlotKey = "body" | "else" | "catch";

export type BlockListPathStep = {
  blockId: string;
  slot: BlockSlotKey;
};

export type BlockListPath = BlockListPathStep[];

export const LINEAR_EDITABLE_BLOCK_TYPES = [
  "launchApp",
  "waitForAccessibility",
  "waitForElement",
  "clickSelector",
  "clickPoint",
  "inputText",
  "swipe",
  "sleep",
  "back",
  "home",
  "intent",
  "keepAwake",
  "toast",
  "log",
] as const;

export const CONTROL_FLOW_EDITABLE_BLOCK_TYPES = [
  "if",
  "forOf",
  "whileGuard",
  "tryCatch",
] as const;

export const EDITABLE_BLOCK_TYPES = [
  ...LINEAR_EDITABLE_BLOCK_TYPES,
  ...CONTROL_FLOW_EDITABLE_BLOCK_TYPES,
] as const;

export type EditableBlockType = (typeof EDITABLE_BLOCK_TYPES)[number];

export type BlockParamField = {
  key: string;
  label: string;
  kind: "string" | "number";
  placeholder?: string;
  helper?: string;
};

export type BlockMetadata = {
  type: BlockType;
  title: string;
  subtitle: string;
  category: "linear" | "control" | "readonly";
  editable: boolean;
  slots: BlockSlotKey[];
  fields: BlockParamField[];
};

const BLOCK_METADATA: Record<BlockType, BlockMetadata> = {
  waitForAccessibility: {
    type: "waitForAccessibility",
    title: "等待无障碍服务",
    subtitle: "权限 / 设备前置",
    category: "linear",
    editable: true,
    slots: [],
    fields: [],
  },
  sleep: {
    type: "sleep",
    title: "延时等待",
    subtitle: "毫秒等待",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "ms", label: "等待毫秒 (ms)", kind: "number", placeholder: "1000" },
    ],
  },
  back: {
    type: "back",
    title: "返回上一页",
    subtitle: "系统导航操作",
    category: "linear",
    editable: true,
    slots: [],
    fields: [],
  },
  home: {
    type: "home",
    title: "回到桌面",
    subtitle: "系统导航操作",
    category: "linear",
    editable: true,
    slots: [],
    fields: [],
  },
  intent: {
    type: "intent",
    title: "打开链接 Intent",
    subtitle: "VIEW Action",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      {
        key: "url",
        label: "目标 URL (http/https)",
        kind: "string",
        placeholder: "https://example.com",
      },
    ],
  },
  clickSelector: {
    type: "clickSelector",
    title: "定位并点击控件",
    subtitle: "无障碍优先 · 坐标回退",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "text", label: "控件文本 (text)", kind: "string", placeholder: "签到" },
      { key: "id", label: "控件 ID (可选，优先)", kind: "string", placeholder: "com.app:id/btn" },
      { key: "desc", label: "无障碍描述 (desc，可选)", kind: "string", placeholder: "关闭" },
      { key: "timeout", label: "查找超时 (ms)", kind: "number", placeholder: "3000" },
    ],
  },
  swipe: {
    type: "swipe",
    title: "滑动手势",
    subtitle: "坐标滑动",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "x1", label: "起点 X1", kind: "number", placeholder: "500" },
      { key: "y1", label: "起点 Y1", kind: "number", placeholder: "1500" },
      { key: "x2", label: "终点 X2", kind: "number", placeholder: "500" },
      { key: "y2", label: "终点 Y2", kind: "number", placeholder: "600" },
      { key: "duration", label: "时长 (ms)", kind: "number", placeholder: "450" },
    ],
  },
  launchApp: {
    type: "launchApp",
    title: "启动 App",
    subtitle: "包名优先 · 或应用名称",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "packageName", label: "包名 (优先)", kind: "string", placeholder: "com.tencent.mm" },
      { key: "appName", label: "应用名称 (无包名时使用)", kind: "string", placeholder: "微信" },
    ],
  },
  waitForElement: {
    type: "waitForElement",
    title: "等待控件出现",
    subtitle: "超时则中止流程",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "text", label: "控件文本 (text)", kind: "string", placeholder: "签到" },
      { key: "id", label: "控件 ID (可选，优先)", kind: "string", placeholder: "com.app:id/btn" },
      { key: "desc", label: "无障碍描述 (desc，可选)", kind: "string", placeholder: "关闭" },
      { key: "timeout", label: "等待超时 (ms)", kind: "number", placeholder: "5000" },
    ],
  },
  inputText: {
    type: "inputText",
    title: "输入文字",
    subtitle: "填入输入框",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "text", label: "要输入的文字", kind: "string", placeholder: "hello" },
      { key: "id", label: "输入框 ID (可选，留空则填当前输入框)", kind: "string", placeholder: "com.app:id/input" },
      { key: "timeout", label: "查找超时 (ms)", kind: "number", placeholder: "3000" },
    ],
  },
  clickPoint: {
    type: "clickPoint",
    title: "点击坐标",
    subtitle: "按屏幕坐标点击",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "x", label: "X", kind: "number", placeholder: "540" },
      { key: "y", label: "Y", kind: "number", placeholder: "1200" },
    ],
  },
  toast: {
    type: "toast",
    title: "弹出提示",
    subtitle: "Toast 消息",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "message", label: "提示内容", kind: "string", placeholder: "运行到这里" },
    ],
  },
  log: {
    type: "log",
    title: "输出日志",
    subtitle: "console.log",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "message", label: "日志内容", kind: "string", placeholder: "step" },
    ],
  },
  if: {
    type: "if",
    title: "条件分支 (if / else)",
    subtitle: "嵌套槽位：body / else",
    category: "control",
    editable: true,
    slots: ["body", "else"],
    fields: [
      { key: "condition", label: "条件表达式", kind: "string", placeholder: "ready" },
    ],
  },
  forOf: {
    type: "forOf",
    title: "遍历列表 (for ... of)",
    subtitle: "嵌套槽位：body",
    category: "control",
    editable: true,
    slots: ["body"],
    fields: [
      { key: "item", label: "循环变量名", kind: "string", placeholder: "item" },
      { key: "list", label: "列表变量或 JSON 数组", kind: "string", placeholder: '["a", "b"]' },
    ],
  },
  whileGuard: {
    type: "whileGuard",
    title: "有界循环 (whileGuard)",
    subtitle: "带最大次数与间隔 · body",
    category: "control",
    editable: true,
    slots: ["body"],
    fields: [
      { key: "condition", label: "循环条件", kind: "string", placeholder: "!done" },
      { key: "max", label: "最大次数 (1-100)", kind: "number", placeholder: "10" },
      { key: "interval", label: "每次间隔 (ms, ≥100)", kind: "number", placeholder: "500" },
    ],
  },
  tryCatch: {
    type: "tryCatch",
    title: "异常捕获 (try / catch)",
    subtitle: "嵌套槽位：body / catch",
    category: "control",
    editable: true,
    slots: ["body", "catch"],
    fields: [
      { key: "error", label: "异常变量名", kind: "string", placeholder: "error" },
    ],
  },
  keepAwake: {
    type: "keepAwake",
    title: "保持屏幕常亮",
    subtitle: "防止息屏中断",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "ms", label: "常亮时长 (ms)", kind: "number", placeholder: "300000" },
    ],
  },
  ocr: {
    type: "ocr",
    title: "读取屏幕文字 (OCR)",
    subtitle: "插件只读块 · 自动回收截图",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  findColor: {
    type: "findColor",
    title: "单点找色",
    subtitle: "图像只读块 · 自动回收截图",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  findMultiColors: {
    type: "findMultiColors",
    title: "多点找色",
    subtitle: "图像只读块 · 自动回收截图",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  barcodeDetectAll: {
    type: "barcodeDetectAll",
    title: "条码识别",
    subtitle: "插件只读块",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  yoloDetect: {
    type: "yoloDetect",
    title: "YOLO 目标检测",
    subtitle: "插件只读块 · 需 Provider",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  flow: {
    type: "flow",
    title: "Flow 链式等待点击",
    subtitle: "6.8+ 插件只读块",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  mailSend: {
    type: "mailSend",
    title: "发送邮件",
    subtitle: "插件只读块",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  rawJs: {
    type: "rawJs",
    title: "原始 JS 片段",
    subtitle: "只读保留块",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
};

export function getBlockMetadata(type: BlockType): BlockMetadata {
  return BLOCK_METADATA[type];
}

export function isEditableBlockType(type: BlockType): type is EditableBlockType {
  return BLOCK_METADATA[type]?.editable ?? false;
}

export function countBlocksRecursive(blocks: Block[]): number {
  let total = 0;
  for (const block of blocks) {
    total += 1;
    if (block.body?.length) total += countBlocksRecursive(block.body);
    if (block.else?.length) total += countBlocksRecursive(block.else);
    if (block.catch?.length) total += countBlocksRecursive(block.catch);
  }
  return total;
}

export function countProjectBlocks(project: Project): number {
  let total = countBlocksRecursive(project.root);
  for (const mod of project.modules) {
    total += countBlocksRecursive(mod.blocks);
  }
  return total;
}

export function collectBlockIds(project: Project): Set<string> {
  const ids = new Set<string>();
  const visit = (blocks: Block[]) => {
    for (const block of blocks) {
      ids.add(block.id);
      if (block.body) visit(block.body);
      if (block.else) visit(block.else);
      if (block.catch) visit(block.catch);
    }
  };
  visit(project.root);
  for (const mod of project.modules) {
    visit(mod.blocks);
  }
  return ids;
}

function generateUniqueIdFromSet(existing: Set<string>, prefix: string): string {
  const cleanPrefix =
    prefix
      .replace(/[^A-Za-z0-9_-]/g, "")
      .replace(/^[^A-Za-z_]/, "b")
      .slice(0, 26) || "block";
  let index = 1;
  while (existing.has(`${cleanPrefix}-${index}`)) {
    index += 1;
  }
  const id = `${cleanPrefix}-${index}`.slice(0, 40);
  existing.add(id);
  return id;
}

export function generateUniqueBlockId(project: Project, prefix: string): string {
  return generateUniqueIdFromSet(collectBlockIds(project), prefix);
}

export function defaultParamsForBlock(type: EditableBlockType): Block["params"] {
  switch (type) {
    case "waitForAccessibility":
    case "back":
    case "home":
      return undefined;
    case "launchApp":
      return { packageName: "com.android.settings" };
    case "waitForElement":
      return { text: "签到", timeout: 5000 };
    case "inputText":
      return { text: "hello", timeout: 3000 };
    case "clickPoint":
      return { x: 540, y: 1200 };
    case "keepAwake":
      return { ms: 300000 };
    case "toast":
      return { message: "运行到这里" };
    case "log":
      return { message: "step" };
    case "sleep":
      return { ms: 1000 };
    case "intent":
      return { url: "https://example.com" };
    case "clickSelector":
      return { text: "签到", timeout: 3000 };
    case "swipe":
      return { x1: 500, y1: 1500, x2: 500, y2: 600, duration: 450 };
    case "if":
      return { condition: "ready" };
    case "forOf":
      return { item: "item", list: '["a", "b"]' };
    case "whileGuard":
      return { condition: "!done", max: 10, interval: 500 };
    case "tryCatch":
      return { error: "error" };
  }
}

export function createBlock(project: Project, type: EditableBlockType): Block {
  const id = generateUniqueBlockId(project, type);
  const params = defaultParamsForBlock(type);
  const block: Block = { id, type, ...(params ? { params } : {}) };
  if (type === "if") {
    block.body = [];
    block.else = [];
  } else if (type === "forOf" || type === "whileGuard") {
    block.body = [];
  } else if (type === "tryCatch") {
    block.body = [];
    block.catch = [];
  }
  return block;
}

export function cloneBlockWithFreshIds(project: Project, source: Block): Block {
  const existing = collectBlockIds(project);
  const cloneNode = (node: Block): Block => {
    const id = generateUniqueIdFromSet(existing, node.id || node.type);
    const cloned: Block = {
      id,
      type: node.type,
      ...(node.params ? { params: { ...node.params } } : {}),
    };
    if (node.body) cloned.body = node.body.map(cloneNode);
    if (node.else) cloned.else = node.else.map(cloneNode);
    if (node.catch) cloned.catch = node.catch.map(cloneNode);
    return cloned;
  };
  return cloneNode(source);
}

function resolveSlot(
  root: Block[],
  path: BlockListPath,
  mutateSlot: (blocks: Block[]) => Block[],
): Block[] {
  if (path.length === 0) {
    return mutateSlot([...root]);
  }
  const [head, ...rest] = path;
  let found = false;
  const next = root.map((block) => {
    if (block.id !== head.blockId) return block;
    found = true;
    const currentSlot = block[head.slot] ?? [];
    const updatedSlot = resolveSlot(currentSlot, rest, mutateSlot);
    return {
      ...block,
      [head.slot]: updatedSlot,
    };
  });
  if (!found) {
    throw new Error(`未找到目标积木槽位：${head.blockId}.${head.slot}`);
  }
  return next;
}

export function getBlocksAtPath(project: Project, path: BlockListPath): Block[] {
  let current = project.root;
  for (const step of path) {
    const container = current.find((b) => b.id === step.blockId);
    if (!container) {
      throw new Error(`未找到容器积木：${step.blockId}`);
    }
    current = container[step.slot] ?? [];
  }
  return current;
}

export function getPathBreadcrumbs(
  project: Project,
  path: BlockListPath,
): Array<{ label: string; path: BlockListPath }> {
  const crumbs: Array<{ label: string; path: BlockListPath }> = [
    { label: "主流程", path: [] },
  ];
  let current = project.root;
  const acc: BlockListPath = [];
  for (const step of path) {
    const container = current.find((b) => b.id === step.blockId);
    acc.push(step);
    const title = container ? getBlockMetadata(container.type).title : step.blockId;
    crumbs.push({
      label: `${title} · ${step.slot}`,
      path: [...acc],
    });
    current = container?.[step.slot] ?? [];
  }
  return crumbs;
}

export function addBlockAtPath(
  project: Project,
  path: BlockListPath,
  type: EditableBlockType,
  index?: number,
): Project {
  const next = cloneProject(project);
  const block = createBlock(next, type);
  next.root = resolveSlot(next.root, path, (list) => {
    const pos =
      index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
    list.splice(pos, 0, block);
    return list;
  });
  return next;
}

export function duplicateBlockAtPath(
  project: Project,
  path: BlockListPath,
  blockId: string,
): Project {
  const next = cloneProject(project);
  next.root = resolveSlot(next.root, path, (list) => {
    const idx = list.findIndex((b) => b.id === blockId);
    if (idx < 0) throw new Error(`未找到要复制的积木：${blockId}`);
    const copy = cloneBlockWithFreshIds(next, list[idx]);
    list.splice(idx + 1, 0, copy);
    return list;
  });
  return next;
}

export function deleteBlockAtPath(
  project: Project,
  path: BlockListPath,
  blockId: string,
): Project {
  const next = cloneProject(project);
  next.root = resolveSlot(next.root, path, (list) => {
    const filtered = list.filter((b) => b.id !== blockId);
    if (filtered.length === list.length) {
      throw new Error(`未找到要删除的积木：${blockId}`);
    }
    return filtered;
  });
  return next;
}

export function moveBlockAtPath(
  project: Project,
  path: BlockListPath,
  blockId: string,
  direction: "up" | "down",
): Project {
  const next = cloneProject(project);
  next.root = resolveSlot(next.root, path, (list) => {
    const idx = list.findIndex((b) => b.id === blockId);
    if (idx < 0) throw new Error(`未找到要移动的积木：${blockId}`);
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return list;
    const [item] = list.splice(idx, 1);
    list.splice(targetIdx, 0, item);
    return list;
  });
  return next;
}

function sanitizeEditableParams(
  type: EditableBlockType,
  raw: Record<string, string | number | boolean | undefined>,
): Block["params"] {
  const toNonNegInt = (val: unknown, fallback: number) => {
    const num = Number(val);
    return Number.isFinite(num) ? Math.max(0, Math.round(num)) : fallback;
  };
  const toInt = (val: unknown, fallback: number) => {
    const num = Number(val);
    return Number.isFinite(num) ? Math.round(num) : fallback;
  };
  const toOptString = (val: unknown) => {
    if (typeof val !== "string") return undefined;
    const trimmed = val.trim();
    return trimmed ? trimmed : undefined;
  };

  switch (type) {
    case "waitForAccessibility":
    case "back":
    case "home":
      return undefined;
    case "launchApp": {
      const next: Record<string, string> = {};
      const packageName = toOptString(raw.packageName);
      const appName = toOptString(raw.appName);
      if (packageName) next.packageName = packageName;
      if (appName) next.appName = appName;
      return next;
    }
    case "waitForElement": {
      const next: Record<string, string | number> = { timeout: toNonNegInt(raw.timeout, 5000) };
      const id = toOptString(raw.id);
      const desc = toOptString(raw.desc);
      const text = toOptString(raw.text);
      if (id) next.id = id;
      if (desc) next.desc = desc;
      if (text) next.text = text;
      return next;
    }
    case "inputText": {
      const next: Record<string, string | number> = {
        text: typeof raw.text === "string" ? raw.text : "",
        timeout: toNonNegInt(raw.timeout, 3000),
      };
      const id = toOptString(raw.id);
      if (id) next.id = id;
      return next;
    }
    case "clickPoint":
      return { x: toInt(raw.x, 540), y: toInt(raw.y, 1200) };
    case "keepAwake":
      return { ms: Math.max(1000, toNonNegInt(raw.ms, 300000)) };
    case "toast":
    case "log":
      return { message: typeof raw.message === "string" ? raw.message : "" };
    case "sleep":
      return { ms: toNonNegInt(raw.ms, 1000) };
    case "intent":
      return { url: typeof raw.url === "string" ? raw.url.trim() : "" };
    case "clickSelector": {
      const next: Record<string, string | number> = {
        timeout: toNonNegInt(raw.timeout, 3000),
      };
      const id = toOptString(raw.id);
      const desc = toOptString(raw.desc);
      const text = toOptString(raw.text);
      if (id) next.id = id;
      if (desc) next.desc = desc;
      if (text) next.text = text;
      return next;
    }
    case "swipe":
      return {
        x1: toInt(raw.x1, 500),
        y1: toInt(raw.y1, 1500),
        x2: toInt(raw.x2, 500),
        y2: toInt(raw.y2, 600),
        duration: Math.max(1, toNonNegInt(raw.duration, 450)),
      };
    case "if":
      return {
        condition:
          typeof raw.condition === "string" && raw.condition.trim()
            ? raw.condition.trim()
            : "true",
      };
    case "forOf":
      return {
        item:
          typeof raw.item === "string" && raw.item.trim()
            ? raw.item.trim()
            : "item",
        list:
          typeof raw.list === "string" && raw.list.trim()
            ? raw.list.trim()
            : "[]",
      };
    case "whileGuard": {
      const maxRaw = toInt(raw.max, 10);
      const intervalRaw = toInt(raw.interval, 500);
      return {
        condition:
          typeof raw.condition === "string" && raw.condition.trim()
            ? raw.condition.trim()
            : "false",
        max: Math.max(1, Math.min(100, maxRaw)),
        interval: Math.max(100, intervalRaw),
      };
    }
    case "tryCatch":
      return {
        error:
          typeof raw.error === "string" && raw.error.trim()
            ? raw.error.trim()
            : "error",
      };
  }
}

export function updateBlockParamsAtPath(
  project: Project,
  path: BlockListPath,
  blockId: string,
  nextParams: Record<string, string | number | boolean | undefined>,
): Project {
  const next = cloneProject(project);
  next.root = resolveSlot(next.root, path, (list) =>
    list.map((block) => {
      if (block.id !== blockId) return block;
      if (!isEditableBlockType(block.type)) {
        throw new Error(`积木 ${block.type} 当前为只读保留类型，不能编辑参数。`);
      }
      const sanitized = sanitizeEditableParams(block.type, nextParams);
      const updated: Block = {
        ...block,
      };
      if (sanitized) updated.params = sanitized;
      else delete updated.params;
      return updated;
    }),
  );
  return next;
}

export function describeBlock(block: Block): {
  title: string;
  detail: string;
  editable: boolean;
  slots: BlockSlotKey[];
} {
  const meta = getBlockMetadata(block.type);
  const p = block.params ?? {};
  let detail = meta.subtitle;

  switch (block.type) {
    case "sleep":
      detail = `等待 ${Number(p.ms ?? 500)} ms`;
      break;
    case "intent":
      detail = p.url ? `打开 ${String(p.url)}` : "VIEW Intent（未设置 URL）";
      break;
    case "clickSelector": {
      const target = p.id
        ? `id("${p.id}")`
        : p.desc
          ? `desc("${p.desc}")`
          : `text("${p.text || "签到"}")`;
      detail = `${target} · 超时 ${Number(p.timeout ?? 3000)} ms`;
      break;
    }
    case "swipe":
      detail = `(${Number(p.x1 ?? 500)}, ${Number(p.y1 ?? 1500)}) → (${Number(p.x2 ?? 500)}, ${Number(p.y2 ?? 600)}) · ${Number(p.duration ?? 450)} ms`;
      break;
    case "launchApp":
      detail = p.packageName ? `启动 ${String(p.packageName)}` : p.appName ? `启动「${String(p.appName)}」` : "未设置应用";
      break;
    case "waitForElement": {
      const target = p.id ? `id("${p.id}")` : p.desc ? `desc("${p.desc}")` : `text("${p.text || "签到"}")`;
      detail = `等待 ${target} · 超时 ${Number(p.timeout ?? 5000)} ms`;
      break;
    }
    case "inputText":
      detail = `输入「${String(p.text ?? "")}」${p.id ? ` → id("${p.id}")` : " → 当前输入框"}`;
      break;
    case "clickPoint":
      detail = `点击 (${Number(p.x ?? 540)}, ${Number(p.y ?? 1200)})`;
      break;
    case "keepAwake":
      detail = `常亮 ${Math.round(Number(p.ms ?? 300000) / 1000)} 秒`;
      break;
    case "toast":
      detail = `提示「${String(p.message ?? "")}」`;
      break;
    case "log":
      detail = `日志「${String(p.message ?? "")}」`;
      break;
    case "if":
      detail = `if (${String(p.condition ?? "true")}) · body ${block.body?.length ?? 0} / else ${block.else?.length ?? 0}`;
      break;
    case "forOf":
      detail = `for (${String(p.item ?? "item")} of ${String(p.list ?? "[]")}) · body ${block.body?.length ?? 0}`;
      break;
    case "whileGuard":
      detail = `while (${String(p.condition ?? "false")}) ≤ ${Number(p.max ?? 10)} 次 · body ${block.body?.length ?? 0}`;
      break;
    case "tryCatch":
      detail = `try (${block.body?.length ?? 0}) / catch (${String(p.error ?? "error")}: ${block.catch?.length ?? 0})`;
      break;
    case "ocr":
      detail = `OCR (${String(p.engine ?? "rapid")}) · 只读保留`;
      break;
    case "rawJs":
      detail = `手动 JS (${String(p.code ?? "").split("\n").length} 行) · 只读保留`;
      break;
    default:
      break;
  }

  return {
    title: meta.title,
    detail,
    editable: meta.editable,
    slots: meta.slots,
  };
}
