import {
  NATIVE_SELECTOR_BY,
  SCROLL_DIRECTIONS,
  SCROLL_METHODS,
  TARGET_SELECTOR_BY,
  type Block,
  type BlockType,
  type Project,
} from "../autojs/models";
import { cloneProject } from "./project-store";

export type BlockSlotKey = "body" | "else" | "catch";

export type BlockListPathStep = {
  blockId: string;
  slot: BlockSlotKey;
};

export type BlockListPath = BlockListPathStep[];

export const LINEAR_EDITABLE_BLOCK_TYPES = [
  "smartClick",
  "dismissPopups",
  "launchAndWait",
  "typeInto",
  "clickIfExists",
  "clickAny",
  "scrollUntil",
  "waitForStable",
  "waitForGone",
  "backUntil",
  "backToApp",
  "toggleNode",
  "selectClick",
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

export const CONTROL_FLOW_EDITABLE_BLOCK_TYPES = ["if", "forOf", "whileGuard", "tryCatch"] as const;

export const EDITABLE_BLOCK_TYPES = [
  ...LINEAR_EDITABLE_BLOCK_TYPES,
  ...CONTROL_FLOW_EDITABLE_BLOCK_TYPES,
] as const;

export type EditableBlockType = (typeof EDITABLE_BLOCK_TYPES)[number];

export type BlockParamSelectOption = {
  value: string;
  label: string;
};

export type BlockParamField = {
  key: string;
  label: string;
  kind: "string" | "number" | "boolean" | "select";
  placeholder?: string;
  helper?: string;
  options?: readonly BlockParamSelectOption[];
};

const NATIVE_BY_OPTIONS: readonly BlockParamSelectOption[] = [
  { value: "textContains", label: "文本包含 (textContains)" },
  { value: "text", label: "文本精确 (text)" },
  { value: "descContains", label: "描述包含 (descContains)" },
  { value: "desc", label: "描述精确 (desc)" },
  { value: "content", label: "文本或描述 (content)" },
  { value: "contentContains", label: "文本或描述包含 (contentContains)" },
  { value: "id", label: "控件 ID (id)" },
  { value: "idContains", label: "ID 包含 (idContains)" },
  { value: "textMatch", label: "文本正则·部分 (textMatch)" },
  { value: "textMatches", label: "文本正则·整串 (textMatches)" },
  { value: "descMatch", label: "描述正则·部分 (descMatch)" },
  { value: "descMatches", label: "描述正则·整串 (descMatches)" },
  { value: "contentMatch", label: "文本/描述正则·部分 (contentMatch)" },
  { value: "contentMatches", label: "文本/描述正则·整串 (contentMatches)" },
  { value: "idMatch", label: "ID 正则·部分 (idMatch)" },
  { value: "idMatches", label: "ID 正则·整串 (idMatches)" },
  { value: "className", label: "类名 (className)" },
  { value: "classNameContains", label: "类名包含 (classNameContains)" },
  { value: "classNameMatch", label: "类名正则·部分 (classNameMatch)" },
  { value: "classNameMatches", label: "类名正则·整串 (classNameMatches)" },
];

const TARGET_BY_OPTIONS: readonly BlockParamSelectOption[] = [
  { value: "textContains", label: "文本包含 (textContains)" },
  { value: "text", label: "文本精确 (text)" },
  { value: "descContains", label: "描述包含 (descContains)" },
  { value: "desc", label: "描述精确 (desc)" },
  { value: "content", label: "文本或描述（纯文本）" },
];

const SCROLL_DIR_OPTIONS: readonly BlockParamSelectOption[] = [
  { value: "down", label: "向下滚动（看下方）" },
  { value: "up", label: "向上滚动（看上方）" },
  { value: "left", label: "向左滚动" },
  { value: "right", label: "向右滚动" },
];

const SCROLL_METHOD_OPTIONS: readonly BlockParamSelectOption[] = [
  { value: "action", label: "无障碍动作（推荐）" },
  { value: "gesture", label: "模拟手势" },
];

const NATIVE_BY_FIELD: BlockParamField = {
  key: "by",
  label: "定位方式",
  kind: "select",
  options: NATIVE_BY_OPTIONS,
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
    fields: [{ key: "ms", label: "等待毫秒 (ms)", kind: "number", placeholder: "1000" }],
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
      {
        key: "id",
        label: "输入框 ID (可选，留空则填当前输入框)",
        kind: "string",
        placeholder: "com.app:id/input",
      },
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
    fields: [{ key: "message", label: "提示内容", kind: "string", placeholder: "运行到这里" }],
  },
  log: {
    type: "log",
    title: "输出日志",
    subtitle: "console.log",
    category: "linear",
    editable: true,
    slots: [],
    fields: [{ key: "message", label: "日志内容", kind: "string", placeholder: "step" }],
  },
  smartClick: {
    type: "smartClick",
    title: "智能点击",
    subtitle: "AutoJs6 6.8.1 原生 · 自动寻可点父级与手势兜底",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "匹配值", kind: "string", placeholder: "确定" },
      { key: "timeout", label: "等待超时 (ms)", kind: "number", placeholder: "5000" },
      { key: "climb", label: "向上寻可点父级", kind: "boolean" },
      { key: "maxClimb", label: "最多寻父层数 (0-12)", kind: "number", placeholder: "4" },
      { key: "gestureFallback", label: "不可点时手势兜底", kind: "boolean" },
      { key: "compass", label: "相对路径 compass（可选，如 p2）", kind: "string", placeholder: "p2" },
    ],
  },
  clickIfExists: {
    type: "clickIfExists",
    title: "存在则点击",
    subtitle: "AutoJs6 6.8.1 原生 · 找不到不报错",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "匹配值", kind: "string", placeholder: "关闭" },
      { key: "timeout", label: "等待超时 (ms)", kind: "number", placeholder: "1500" },
    ],
  },
  clickAny: {
    type: "clickAny",
    title: "任一命中即点",
    subtitle: "AutoJs6 6.8.1 原生 · 多候选目标按序命中",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      {
        key: "targets",
        label: "候选文案（逗号分隔）",
        kind: "string",
        placeholder: "跳过, 关闭, 以后再说",
      },
      { key: "by", label: "匹配方式", kind: "select", options: TARGET_BY_OPTIONS },
      { key: "timeout", label: "等待超时 (ms)", kind: "number", placeholder: "3000" },
    ],
  },
  scrollUntil: {
    type: "scrollUntil",
    title: "滚动直到找到",
    subtitle: "AutoJs6 6.8.1 原生 · 列表查找控件",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "目标匹配值", kind: "string", placeholder: "目标项" },
      { key: "direction", label: "滚动方向", kind: "select", options: SCROLL_DIR_OPTIONS },
      { key: "maxSteps", label: "最大步数 (1-100)", kind: "number", placeholder: "10" },
      { key: "method", label: "滚动方式", kind: "select", options: SCROLL_METHOD_OPTIONS },
      { key: "timeout", label: "单步查找 (ms)", kind: "number", placeholder: "800" },
      { key: "varName", label: "结果变量名（可选）", kind: "string", placeholder: "_found" },
    ],
  },
  typeInto: {
    type: "typeInto",
    title: "智能输入",
    subtitle: "AutoJs6 6.8.1 原生 · 清空 / 校验 / 提交",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "输入框定位值", kind: "string", placeholder: "搜索" },
      { key: "text", label: "输入内容", kind: "string", placeholder: "AutoJs6" },
      { key: "clear", label: "输入前清空", kind: "boolean" },
      { key: "submit", label: "输入后提交", kind: "boolean" },
      { key: "verify", label: "校验输入结果", kind: "boolean" },
      { key: "timeout", label: "等待超时 (ms)", kind: "number", placeholder: "5000" },
    ],
  },
  dismissPopups: {
    type: "dismissPopups",
    title: "关闭干扰弹窗",
    subtitle: "AutoJs6 6.8.1 原生 · 清理开屏 / 广告弹窗",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      {
        key: "targets",
        label: "弹窗按钮（逗号分隔）",
        kind: "string",
        placeholder: "跳过, 关闭, 暂不, 以后再说, 取消, 我知道了",
      },
      { key: "once", label: "只关一次", kind: "boolean" },
      { key: "maxRounds", label: "最多轮数 (1-20)", kind: "number", placeholder: "3" },
      { key: "timeout", label: "单轮超时 (ms)", kind: "number", placeholder: "800" },
    ],
  },
  waitForStable: {
    type: "waitForStable",
    title: "等待界面稳定",
    subtitle: "AutoJs6 6.8.1 原生 · 防动画未结束误点",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "页面稳定标志", kind: "string", placeholder: "首页" },
      { key: "timeout", label: "超时 (ms)", kind: "number", placeholder: "8000" },
    ],
  },
  waitForGone: {
    type: "waitForGone",
    title: "等待控件消失",
    subtitle: "AutoJs6 6.8.1 原生 · 等待加载遮罩结束",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "待消失控件", kind: "string", placeholder: "加载中" },
      { key: "timeout", label: "超时 (ms)", kind: "number", placeholder: "10000" },
    ],
  },
  launchAndWait: {
    type: "launchAndWait",
    title: "启动并等待就绪",
    subtitle: "AutoJs6 6.8.1 原生 · 等待目标 App 到前台",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "pkg", label: "应用包名或名称", kind: "string", placeholder: "com.tencent.mm" },
      { key: "timeout", label: "超时 (ms)", kind: "number", placeholder: "10000" },
      { key: "bringToFront", label: "已在后台时拉回前台", kind: "boolean" },
    ],
  },
  backUntil: {
    type: "backUntil",
    title: "连续返回直到",
    subtitle: "AutoJs6 6.8.1 原生 · 回到目标锚点页",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "目标页面标志", kind: "string", placeholder: "首页" },
      { key: "maxTimes", label: "最多返回次数 (1-30)", kind: "number", placeholder: "5" },
      { key: "delay", label: "每次间隔 (ms)", kind: "number", placeholder: "600" },
    ],
  },
  backToApp: {
    type: "backToApp",
    title: "返回至应用",
    subtitle: "AutoJs6 6.8.1 原生 · 跨应用跳转后安全回退",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      { key: "pkg", label: "应用包名或名称", kind: "string", placeholder: "com.tencent.mm" },
      { key: "maxTimes", label: "最多返回次数 (1-30)", kind: "number", placeholder: "5" },
      { key: "delay", label: "每次间隔 (ms)", kind: "number", placeholder: "600" },
    ],
  },
  toggleNode: {
    type: "toggleNode",
    title: "切换开关",
    subtitle: "AutoJs6 6.8.1 原生 · 按目标状态幂等切换",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      NATIVE_BY_FIELD,
      { key: "value", label: "开关名称", kind: "string", placeholder: "通知" },
      { key: "checked", label: "目标状态（开启）", kind: "boolean" },
      { key: "timeout", label: "等待超时 (ms)", kind: "number", placeholder: "5000" },
    ],
  },
  selectClick: {
    type: "selectClick",
    title: "选择器表达式点击",
    subtitle: "AutoJs6 6.8.1 原生 · select() 语法 + smartClick",
    category: "linear",
    editable: true,
    slots: [],
    fields: [
      {
        key: "query",
        label: "select() 查询表达式",
        kind: "string",
        placeholder: 'text="确定" clickable',
      },
      { key: "timeout", label: "等待超时 (ms)", kind: "number", placeholder: "5000" },
    ],
  },
  if: {
    type: "if",
    title: "条件分支 (if / else)",
    subtitle: "嵌套槽位：body / else",
    category: "control",
    editable: true,
    slots: ["body", "else"],
    fields: [{ key: "condition", label: "条件表达式", kind: "string", placeholder: "ready" }],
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
    fields: [{ key: "error", label: "异常变量名", kind: "string", placeholder: "error" }],
  },
  keepAwake: {
    type: "keepAwake",
    title: "保持屏幕常亮",
    subtitle: "防止息屏中断",
    category: "linear",
    editable: true,
    slots: [],
    fields: [{ key: "ms", label: "常亮时长 (ms)", kind: "number", placeholder: "300000" }],
  },
  ocr: {
    type: "ocr",
    title: "读取屏幕文字 (OCR)",
    subtitle: "ML Kit / Paddle / Rapid 插件 · 自动回收截图",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  findColor: {
    type: "findColor",
    title: "单点找色",
    subtitle: "OpenCV 图像只读块 · 自动回收截图",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  findMultiColors: {
    type: "findMultiColors",
    title: "多点找色",
    subtitle: "OpenCV 图像只读块 · 自动回收截图",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  barcodeDetectAll: {
    type: "barcodeDetectAll",
    title: "条码识别",
    subtitle: "ML Kit Barcode 插件 · 自动截屏回收",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  yoloDetect: {
    type: "yoloDetect",
    title: "YOLO 目标检测",
    subtitle: "YOLO Provider 插件 · 自动回收截图",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  flow: {
    type: "flow",
    title: "Flow 链式等待点击",
    subtitle: "AutoJs6 6.8+ 内置异步链",
    category: "readonly",
    editable: false,
    slots: [],
    fields: [],
  },
  mailSend: {
    type: "mailSend",
    title: "发送邮件",
    subtitle: "3-Stamp Mail 插件 · 需先配置默认账户",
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

export const BLOCK_SLOTS: readonly BlockSlotKey[] = ["body", "else", "catch"];

/** Every block in pre-order, descending into body → else → catch. */
export function flattenBlocks(blocks: Block[]): Block[] {
  return blocks.flatMap((block) => [
    block,
    ...BLOCK_SLOTS.flatMap((slot) => flattenBlocks(block[slot] ?? [])),
  ]);
}

function flattenProjectBlocks(project: Project): Block[] {
  return [project.root, ...project.modules.map((mod) => mod.blocks)].flatMap((list) =>
    flattenBlocks(list),
  );
}

export function countProjectBlocks(project: Project): number {
  return flattenProjectBlocks(project).length;
}

export function collectBlockIds(project: Project): Set<string> {
  return new Set(flattenProjectBlocks(project).map((block) => block.id));
}

/** Path to the block list that contains `targetId`, or null when it is absent. */
export function findBlockPath(
  blocks: Block[],
  targetId: string,
  prefix: BlockListPath = [],
): BlockListPath | null {
  for (const block of blocks) {
    if (block.id === targetId) return prefix;
    for (const slot of BLOCK_SLOTS) {
      const found = findBlockPath(block[slot] ?? [], targetId, [
        ...prefix,
        { blockId: block.id, slot },
      ]);
      if (found) return found;
    }
  }
  return null;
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
    case "smartClick":
      return {
        by: "textContains",
        value: "确定",
        timeout: 5000,
        climb: true,
        maxClimb: 4,
        gestureFallback: true,
      };
    case "clickIfExists":
      return { by: "textContains", value: "关闭", timeout: 1500 };
    case "clickAny":
      return { targets: "跳过, 关闭, 以后再说", by: "textContains", timeout: 3000 };
    case "scrollUntil":
      return {
        by: "textContains",
        value: "目标项",
        direction: "down",
        maxSteps: 10,
        method: "action",
        timeout: 800,
        varName: "_found",
      };
    case "typeInto":
      return {
        by: "textContains",
        value: "搜索",
        text: "AutoJs6",
        clear: true,
        submit: false,
        verify: true,
        timeout: 5000,
      };
    case "dismissPopups":
      return {
        targets: "跳过, 关闭, 暂不, 以后再说, 取消, 我知道了",
        once: false,
        maxRounds: 3,
        timeout: 800,
      };
    case "waitForStable":
      return { by: "textContains", value: "首页", timeout: 8000 };
    case "waitForGone":
      return { by: "textContains", value: "加载中", timeout: 10000 };
    case "launchAndWait":
      return { pkg: "com.tencent.mm", timeout: 10000, bringToFront: true };
    case "backUntil":
      return { by: "textContains", value: "首页", maxTimes: 5, delay: 600 };
    case "backToApp":
      return { pkg: "com.tencent.mm", maxTimes: 5, delay: 600 };
    case "toggleNode":
      return { by: "textContains", value: "通知", checked: true, timeout: 5000 };
    case "selectClick":
      return { query: 'text="确定" clickable', timeout: 5000 };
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
): { label: string; path: BlockListPath }[] {
  const crumbs: { label: string; path: BlockListPath }[] = [{ label: "主流程", path: [] }];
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
    const pos = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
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

export function deleteBlockAtPath(project: Project, path: BlockListPath, blockId: string): Project {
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
  const toBool = (val: unknown, fallback: boolean) => {
    if (typeof val === "boolean") return val;
    if (val === "true") return true;
    if (val === "false") return false;
    return fallback;
  };
  const toEnum = <T extends string>(val: unknown, allowed: readonly T[], fallback: T): T =>
    typeof val === "string" && (allowed as readonly string[]).includes(val)
      ? (val as T)
      : fallback;

  const sanitizeSelector = (defaultTimeout: number) => {
    const next: Record<string, string | number> = {
      timeout: toNonNegInt(raw.timeout, defaultTimeout),
    };
    const id = toOptString(raw.id);
    const desc = toOptString(raw.desc);
    const text = toOptString(raw.text);
    if (id) next.id = id;
    if (desc) next.desc = desc;
    if (text) next.text = text;
    return next;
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
    case "waitForElement":
      return sanitizeSelector(5000);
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
    case "smartClick": {
      const next: Record<string, string | number | boolean> = {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "确定",
        timeout: toNonNegInt(raw.timeout, 5000),
        climb: toBool(raw.climb, true),
        maxClimb: Math.max(0, Math.min(12, toInt(raw.maxClimb, 4))),
        gestureFallback: toBool(raw.gestureFallback, true),
      };
      const compass = toOptString(raw.compass);
      if (compass) next.compass = compass;
      return next;
    }
    case "clickIfExists":
      return {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "关闭",
        timeout: toNonNegInt(raw.timeout, 1500),
      };
    case "clickAny":
      return {
        targets:
          typeof raw.targets === "string" && raw.targets.trim()
            ? raw.targets.trim()
            : "跳过, 关闭, 以后再说",
        by: toEnum(raw.by, TARGET_SELECTOR_BY, "textContains"),
        timeout: toNonNegInt(raw.timeout, 3000),
      };
    case "scrollUntil": {
      const next: Record<string, string | number> = {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "目标项",
        direction: toEnum(raw.direction, SCROLL_DIRECTIONS, "down"),
        maxSteps: Math.max(1, Math.min(100, toInt(raw.maxSteps, 10))),
        method: toEnum(raw.method, SCROLL_METHODS, "action"),
        timeout: toNonNegInt(raw.timeout, 800),
      };
      const varName = toOptString(raw.varName);
      if (varName) next.varName = varName;
      return next;
    }
    case "typeInto":
      return {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "搜索",
        text: typeof raw.text === "string" ? raw.text : "",
        clear: toBool(raw.clear, true),
        submit: toBool(raw.submit, false),
        verify: toBool(raw.verify, true),
        timeout: toNonNegInt(raw.timeout, 5000),
      };
    case "dismissPopups":
      return {
        targets:
          typeof raw.targets === "string" && raw.targets.trim()
            ? raw.targets.trim()
            : "跳过, 关闭, 暂不, 以后再说, 取消, 我知道了",
        once: toBool(raw.once, false),
        maxRounds: Math.max(1, Math.min(20, toInt(raw.maxRounds, 3))),
        timeout: toNonNegInt(raw.timeout, 800),
      };
    case "waitForStable":
      return {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "首页",
        timeout: Math.max(500, toNonNegInt(raw.timeout, 8000)),
      };
    case "waitForGone":
      return {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "加载中",
        timeout: Math.max(500, toNonNegInt(raw.timeout, 10000)),
      };
    case "launchAndWait":
      return {
        pkg: typeof raw.pkg === "string" && raw.pkg.trim() ? raw.pkg.trim() : "com.tencent.mm",
        timeout: Math.max(1000, toNonNegInt(raw.timeout, 10000)),
        bringToFront: toBool(raw.bringToFront, true),
      };
    case "backUntil":
      return {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "首页",
        maxTimes: Math.max(1, Math.min(30, toInt(raw.maxTimes, 5))),
        delay: Math.max(100, toNonNegInt(raw.delay, 600)),
      };
    case "backToApp":
      return {
        pkg: typeof raw.pkg === "string" && raw.pkg.trim() ? raw.pkg.trim() : "com.tencent.mm",
        maxTimes: Math.max(1, Math.min(30, toInt(raw.maxTimes, 5))),
        delay: Math.max(100, toNonNegInt(raw.delay, 600)),
      };
    case "toggleNode":
      return {
        by: toEnum(raw.by, NATIVE_SELECTOR_BY, "textContains"),
        value: typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : "通知",
        checked: toBool(raw.checked, true),
        timeout: toNonNegInt(raw.timeout, 5000),
      };
    case "selectClick":
      return {
        query:
          typeof raw.query === "string" && raw.query.trim()
            ? raw.query.trim()
            : 'text="确定" clickable',
        timeout: toNonNegInt(raw.timeout, 5000),
      };
    case "sleep":
      return { ms: toNonNegInt(raw.ms, 1000) };
    case "intent":
      return { url: typeof raw.url === "string" ? raw.url.trim() : "" };
    case "clickSelector":
      return sanitizeSelector(3000);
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
          typeof raw.condition === "string" && raw.condition.trim() ? raw.condition.trim() : "true",
      };
    case "forOf":
      return {
        item: typeof raw.item === "string" && raw.item.trim() ? raw.item.trim() : "item",
        list: typeof raw.list === "string" && raw.list.trim() ? raw.list.trim() : "[]",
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
        error: typeof raw.error === "string" && raw.error.trim() ? raw.error.trim() : "error",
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
      detail = p.packageName
        ? `启动 ${String(p.packageName)}`
        : p.appName
          ? `启动「${String(p.appName)}」`
          : "未设置应用";
      break;
    case "waitForElement": {
      const target = p.id
        ? `id("${p.id}")`
        : p.desc
          ? `desc("${p.desc}")`
          : `text("${p.text || "签到"}")`;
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
    case "smartClick": {
      const by = String(p.by ?? "textContains");
      const val = String(p.value ?? "确定");
      const compass = p.compass ? ` · compass(${String(p.compass)})` : "";
      detail = `${by}("${val}")${compass} · 超时 ${Number(p.timeout ?? 5000)} ms`;
      break;
    }
    case "clickIfExists":
      detail = `${String(p.by ?? "textContains")}("${String(p.value ?? "关闭")}") · 超时 ${Number(p.timeout ?? 1500)} ms`;
      break;
    case "clickAny":
      detail = `候选：${String(p.targets ?? "跳过, 关闭, 以后再说")} · 超时 ${Number(p.timeout ?? 3000)} ms`;
      break;
    case "scrollUntil":
      detail = `${String(p.direction ?? "down")} 最多 ${Number(p.maxSteps ?? 10)} 步 → ${String(p.by ?? "textContains")}("${String(p.value ?? "目标项")}")`;
      break;
    case "typeInto":
      detail = `${String(p.by ?? "textContains")}("${String(p.value ?? "搜索")}") ← 「${String(p.text ?? "")}」`;
      break;
    case "dismissPopups":
      detail = `${String(p.targets ?? "跳过, 关闭")} · ${p.once ? "仅一次" : `最多 ${Number(p.maxRounds ?? 3)} 轮`}`;
      break;
    case "waitForStable":
      detail = `稳定标志 ${String(p.by ?? "textContains")}("${String(p.value ?? "首页")}") · ${Number(p.timeout ?? 8000)} ms`;
      break;
    case "waitForGone":
      detail = `等待消失 ${String(p.by ?? "textContains")}("${String(p.value ?? "加载中")}") · ${Number(p.timeout ?? 10000)} ms`;
      break;
    case "launchAndWait":
      detail = `启动 ${String(p.pkg ?? "com.tencent.mm")} · 超时 ${Number(p.timeout ?? 10000)} ms`;
      break;
    case "backUntil":
      detail = `返回直到 ${String(p.by ?? "textContains")}("${String(p.value ?? "首页")}") · 最多 ${Number(p.maxTimes ?? 5)} 次`;
      break;
    case "backToApp":
      detail = `返回至 ${String(p.pkg ?? "com.tencent.mm")} · 最多 ${Number(p.maxTimes ?? 5)} 次`;
      break;
    case "toggleNode":
      detail = `${String(p.by ?? "textContains")}("${String(p.value ?? "通知")}") → ${p.checked === false ? "关" : "开"}`;
      break;
    case "selectClick":
      detail = `select(${String(p.query ?? 'text="确定" clickable')}) · 超时 ${Number(p.timeout ?? 5000)} ms`;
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
