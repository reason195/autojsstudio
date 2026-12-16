import { NATIVE_SELECTOR_BY, type Block, type Project } from "./models";

export type BlockLineRange = {
  startLine: number;
  endLine: number;
};

export type CodegenWithMapResult = {
  code: string;
  blockRanges: Record<string, BlockLineRange>;
};

const q = (value: unknown) => JSON.stringify(String(value ?? ""));
const ident = (value: unknown, fallback: string) => {
  const name = String(value || fallback).replace(/[^A-Za-z0-9_$]/g, "_");
  return /^[A-Za-z_$]/.test(name) ? name : `_${name}`;
};
const expr = (p: Block["params"], key: string, fallback: string) => String(p?.[key] ?? fallback);
const num = (p: Block["params"], key: string, fallback: number) => Number(p?.[key] ?? fallback);
const bool = (p: Block["params"], key: string, fallback: boolean) =>
  typeof p?.[key] === "boolean" ? (p[key] as boolean) : fallback;
const selectorOf = (p: Block["params"], fallbackText: string) =>
  p?.id ? `id(${q(p.id)})` : p?.desc ? `desc(${q(p.desc)})` : `text(${q(p?.text || fallbackText)})`;

const NATIVE_SELECTOR_BY_SET = new Set<string>(NATIVE_SELECTOR_BY);
const TARGET_SPLIT_RE = /[,，;；|\n]+/;

function nativeSelectorOf(p: Block["params"], fallbackValue: string): string {
  const rawBy = String(p?.by ?? "textContains").trim();
  const by = NATIVE_SELECTOR_BY_SET.has(rawBy) ? rawBy : "textContains";
  const val = String(p?.value ?? "").trim() || fallbackValue;
  return `${by}(${q(val)})`;
}

function targetArrayJs(raw: unknown, by: string): string {
  const items = String(raw ?? "")
    .split(TARGET_SPLIT_RE)
    .map((item) => item.trim())
    .filter(Boolean);
  const list = items.length > 0 ? items : ["关闭"];
  return (
    "[" +
    list
      .map((item) => {
        if (by === "text") return `text(${q(item)})`;
        if (by === "textContains") return `textContains(${q(item)})`;
        if (by === "desc") return `desc(${q(item)})`;
        if (by === "descContains") return `descContains(${q(item)})`;
        return q(item);
      })
      .join(", ") +
    "]"
  );
}

const ACCESSIBILITY_BLOCK_TYPES = new Set([
  "clickSelector",
  "waitForElement",
  "inputText",
  "clickPoint",
  "swipe",
  "back",
  "home",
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
  "yoloDetect",
  "flow",
  "barcodeDetectAll",
]);

const SCREEN_CAPTURE_BLOCK_TYPES = new Set(["ocr", "findColor", "findMultiColors", "yoloDetect"]);

const RAW_ACCESSIBILITY_RE =
  /\b(?:text|textContains|textMatch|textMatches|desc|descContains|descMatch|descMatches|content|contentContains|contentMatch|contentMatches|id|idContains|idMatch|idMatches|click|longClick|swipe|gesture|back|home|setText|currentPackage|smartClick|clickIfExists|clickAny|scrollUntil|typeInto|dismissPopups|waitForStable|waitForGone|launchAndWait|backUntil|backToApp|toggle|select|images\.captureScreen|captureScreen)\s*\(|__(?:guardCheck|clickByBounds|safeBackToAnchor|waitAndReturn|safeScrollUp|swipeDir|smartTapImage|matchesAnchor|clickRatioFallback)\b/;
const RAW_CAPTURE_RE = /(?:images\.captureScreen|captureScreen|__smartTapImage)\s*\(|\bocr\./;
const RAW_AWAIT_RE = /\bawait\b/;

function stripCommentsAndStrings(source: string): string {
  return source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n\r]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,
    " ",
  );
}

type ProjectCapabilities = {
  hasExplicitWaitForAccessibility: boolean;
  needsAccessibility: boolean;
  needsScreenCapture: boolean;
  needsAsyncMain: boolean;
};

function scanBlocks(blocks: Block[], caps: ProjectCapabilities): void {
  for (const block of blocks) {
    if (block.type === "waitForAccessibility") {
      caps.hasExplicitWaitForAccessibility = true;
    }
    if (ACCESSIBILITY_BLOCK_TYPES.has(block.type)) {
      caps.needsAccessibility = true;
    }
    if (SCREEN_CAPTURE_BLOCK_TYPES.has(block.type)) {
      caps.needsScreenCapture = true;
    }
    if (block.type === "rawJs") {
      const code = String(block.params?.code ?? "");
      const codeNoComments = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g, " ");
      const codeStripped = stripCommentsAndStrings(code);
      if (RAW_ACCESSIBILITY_RE.test(codeNoComments)) caps.needsAccessibility = true;
      if (RAW_CAPTURE_RE.test(codeNoComments)) caps.needsScreenCapture = true;
      if (RAW_AWAIT_RE.test(codeStripped)) caps.needsAsyncMain = true;
    }
    if (block.body?.length) scanBlocks(block.body, caps);
    if (block.else?.length) scanBlocks(block.else, caps);
    if (block.catch?.length) scanBlocks(block.catch, caps);
  }
}

function analyzeProjectCapabilities(project: Project): ProjectCapabilities {
  const caps: ProjectCapabilities = {
    hasExplicitWaitForAccessibility: false,
    needsAccessibility: false,
    needsScreenCapture: false,
    needsAsyncMain: false,
  };
  scanBlocks(project.root, caps);
  for (const mod of project.modules) {
    scanBlocks(mod.blocks, caps);
  }
  return caps;
}

function pushScreenCaptureLines(
  pushText: (text: string) => void,
  pad: string,
  id: string,
  innerLines: string[],
  skipMessage: string,
): void {
  const body = innerLines.map((line) => `${pad}      ${line}`).join("\n");
  pushText(
    [
      `${pad}if (__ensureScreenCapture()) {`,
      `${pad}  const image_${id} = images.captureScreen();`,
      `${pad}  try {`,
      `${pad}    if (image_${id}) {`,
      body,
      `${pad}    } else {`,
      `${pad}      console.warn(${q(skipMessage)});`,
      `${pad}    }`,
      `${pad}  } finally {`,
      `${pad}    if (image_${id}) image_${id}.recycle();`,
      `${pad}  }`,
      `${pad}} else {`,
      `${pad}  console.warn(${q("未获取截图权限，已跳过当前图像识别步骤")});`,
      `${pad}}`,
    ].join("\n"),
  );
}

function renderBlockLines(
  block: Block,
  depth: number,
  lines: string[],
  ranges: Record<string, BlockLineRange>,
): void {
  const p = block.params ?? {};
  const pad = "  ".repeat(depth);
  const id = ident(block.id, "block");
  const startLine = lines.length + 1;

  const pushText = (text: string) => {
    lines.push(...text.split("\n"));
  };

  const renderSlot = (children: Block[] = []) => {
    if (children.length === 0) {
      lines.push("");
      return;
    }
    for (const child of children) {
      renderBlockLines(child, depth + 1, lines, ranges);
    }
  };

  switch (block.type) {
    case "waitForAccessibility":
      lines.push(`${pad}auto.waitFor();`);
      break;
    case "sleep":
      lines.push(`${pad}sleep(${Math.max(0, num(p, "ms", 500))});`);
      break;
    case "keepAwake":
      lines.push(`${pad}device.keepAwake(${Math.max(1, num(p, "ms", 300000))});`);
      break;
    case "back":
      lines.push(`${pad}back();`);
      break;
    case "home":
      lines.push(`${pad}home();`);
      break;
    case "intent":
      lines.push(`${pad}app.startActivity({ action: "VIEW", data: ${q(p.url)} });`);
      break;
    case "clickSelector": {
      const selector = selectorOf(p, "签到");
      pushText(
        [
          `${pad}const node_${id} = ${selector}.findOne(${Math.max(0, num(p, "timeout", 3000))});`,
          `${pad}if (node_${id}) {`,
          `${pad}  const clicked_${id} = node_${id}.clickable() ? node_${id}.click() : false;`,
          `${pad}  if (!clicked_${id}) {`,
          `${pad}    const rect_${id} = node_${id}.bounds();`,
          `${pad}    if (rect_${id}) {`,
          `${pad}      const cx_${id} = rect_${id}.centerX();`,
          `${pad}      const cy_${id} = rect_${id}.centerY();`,
          `${pad}      if (cx_${id} > 24 && cy_${id} > 72 && cy_${id} < device.height - 48) click(cx_${id}, cy_${id});`,
          `${pad}    }`,
          `${pad}  }`,
          `${pad}}`,
        ].join("\n"),
      );
      break;
    }
    case "launchApp": {
      const pkg = String(p.packageName ?? "").trim();
      const appName = String(p.appName ?? "").trim();
      const waitMs = Math.max(0, num(p, "waitMs", 0));
      if (pkg && appName) {
        lines.push(
          `${pad}if (!app.launch(${q(pkg)}) && !app.launchApp(${q(appName)})) throw new Error(${q(`无法启动应用：${pkg} / ${appName}`)});`,
        );
      } else if (pkg) {
        lines.push(
          `${pad}if (!app.launch(${q(pkg)})) throw new Error(${q(`无法启动应用：${pkg}`)});`,
        );
      } else {
        const targetName = appName || "设置";
        lines.push(
          `${pad}if (!app.launchApp(${q(targetName)})) throw new Error(${q(`无法启动应用：${targetName}`)});`,
        );
      }
      if (waitMs > 0) lines.push(`${pad}sleep(${waitMs});`);
      break;
    }
    case "waitForElement": {
      const selector = selectorOf(p, "签到");
      const timeout = Math.max(0, num(p, "timeout", 5000));
      const onMissing = String(p.onMissing ?? "throw");
      if (onMissing === "skip") {
        pushText(
          `${pad}const wait_${id} = ${selector}.findOne(${timeout});\n${pad}if (!wait_${id}) console.warn(${q(`等待控件超时（已跳过）：${selector}`)});`,
        );
      } else if (onMissing === "pause") {
        pushText(
          `${pad}const wait_${id} = ${selector}.findOne(${timeout});\n${pad}if (!wait_${id}) {\n${pad}  toastLog(${q(`等待控件超时：${selector}，请手动处理`)});\n${pad}  sleep(8000);\n${pad}}`,
        );
      } else if (onMissing === "retry") {
        pushText(
          `${pad}let wait_${id} = ${selector}.findOne(${timeout});\n${pad}if (!wait_${id}) {\n${pad}  sleep(1000);\n${pad}  wait_${id} = ${selector}.findOne(${timeout});\n${pad}}\n${pad}if (!wait_${id}) console.warn(${q(`等待控件超时（重试后跳过）：${selector}`)});`,
        );
      } else {
        pushText(
          `${pad}const wait_${id} = ${selector}.findOne(${timeout});\n${pad}if (!wait_${id}) throw new Error(${q(`等待控件超时：${selector}`)});`,
        );
      }
      break;
    }
    case "inputText": {
      const hasValue = p.value !== undefined && String(p.value) !== "";
      const inputVal = hasValue ? String(p.value) : String(p.text ?? "");
      const timeout = Math.max(0, num(p, "timeout", 3000));
      const targetSelector = p.id
        ? `id(${q(p.id)})`
        : p.desc
          ? `desc(${q(p.desc)})`
          : p.targetText
            ? `text(${q(p.targetText)})`
            : "";
      if (targetSelector) {
        const onMissing = String(p.onMissing ?? "throw");
        const missingLine =
          onMissing === "skip"
            ? `${pad}  console.warn(${q(`未找到输入框：${targetSelector}`)});`
            : onMissing === "pause"
              ? `${pad}  toastLog(${q(`未找到输入框：${targetSelector}，请手动处理`)});\n${pad}  sleep(8000);`
              : `${pad}  throw new Error(${q(`未找到输入框：${p.id || p.desc || p.targetText}`)});`;
        pushText(
          [
            `${pad}const input_${id} = ${targetSelector}.findOne(${timeout});`,
            `${pad}if (!input_${id}) {`,
            missingLine,
            `${pad}} else if (!input_${id}.setText(${q(inputVal)})) {`,
            `${pad}  const rect_${id} = input_${id}.bounds();`,
            `${pad}  if (rect_${id} && rect_${id}.centerX() > 0 && rect_${id}.centerY() > 0) click(rect_${id}.centerX(), rect_${id}.centerY());`,
            `${pad}  else input_${id}.click();`,
            `${pad}  sleep(250);`,
            `${pad}  setText(${q(inputVal)});`,
            `${pad}}`,
          ].join("\n"),
        );
      } else {
        lines.push(`${pad}setText(${q(inputVal)});`);
      }
      break;
    }
    case "clickPoint":
      lines.push(`${pad}click(${num(p, "x", 540)}, ${num(p, "y", 1200)});`);
      break;
    case "toast":
      lines.push(`${pad}toast(${q(p.message)});`);
      break;
    case "log":
      lines.push(`${pad}console.log(${q(p.message)});`);
      break;
    case "smartClick": {
      const sel = nativeSelectorOf(p, "确定");
      const timeout = Math.max(0, Math.round(num(p, "timeout", 5000)));
      const climb = bool(p, "climb", true);
      const maxClimb = Math.max(0, Math.min(12, Math.round(num(p, "maxClimb", 4))));
      const gestureFallback = bool(p, "gestureFallback", true);
      const compass = String(p.compass ?? "").trim();
      const opts: string[] = [];
      if (timeout > 0) opts.push(`timeout: ${timeout}`);
      if (!climb) opts.push("climb: false");
      if (climb && maxClimb !== 4) opts.push(`maxClimb: ${maxClimb}`);
      if (!gestureFallback) opts.push("gestureFallback: false");
      const optArg = opts.length > 0 ? `, { ${opts.join(", ")} }` : "";
      if (!compass) {
        lines.push(`${pad}smartClick(${sel}${optArg});`);
      } else {
        const waitMs = timeout > 0 ? timeout : 3000;
        const clickOpts: string[] = [];
        if (!climb) clickOpts.push("climb: false");
        if (climb && maxClimb !== 4) clickOpts.push(`maxClimb: ${maxClimb}`);
        if (!gestureFallback) clickOpts.push("gestureFallback: false");
        const clickOptArg = clickOpts.length > 0 ? `, { ${clickOpts.join(", ")} }` : "";
        const label = String(p.value ?? "确定");
        pushText(
          [
            `${pad}const anchor_${id} = ${sel}.findOne(${waitMs});`,
            `${pad}const target_${id} = anchor_${id} ? (anchor_${id}.compass(${q(compass)}) || anchor_${id}) : null;`,
            `${pad}if (target_${id}) {`,
            `${pad}  smartClick(target_${id}${clickOptArg});`,
            `${pad}} else {`,
            `${pad}  console.warn(${q(`未找到控件：${label}`)});`,
            `${pad}}`,
          ].join("\n"),
        );
      }
      break;
    }
    case "clickIfExists": {
      const sel = nativeSelectorOf(p, "关闭");
      const timeout = Math.max(0, Math.round(num(p, "timeout", 1500)));
      lines.push(
        timeout > 0
          ? `${pad}clickIfExists(${sel}, ${timeout});`
          : `${pad}clickIfExists(${sel});`,
      );
      break;
    }
    case "clickAny": {
      const by = String(p.by ?? "textContains").trim() || "textContains";
      const arr = targetArrayJs(p.targets ?? "跳过, 关闭, 以后再说", by);
      const timeout = Math.max(0, Math.round(num(p, "timeout", 3000)));
      lines.push(
        timeout > 0 ? `${pad}clickAny(${arr}, ${timeout});` : `${pad}clickAny(${arr});`,
      );
      break;
    }
    case "scrollUntil": {
      const sel = nativeSelectorOf(p, "目标项");
      const dir = String(p.direction ?? "down").trim() || "down";
      const maxSteps = Math.max(1, Math.min(100, Math.round(num(p, "maxSteps", 10))));
      const method = String(p.method ?? "action").trim() || "action";
      const timeout = Math.max(0, Math.round(num(p, "timeout", 800)));
      const rawVar = String(p.varName ?? "").trim();
      const opts = [`direction: ${q(dir)}`, `maxSteps: ${maxSteps}`];
      if (method !== "action") opts.push(`method: ${q(method)}`);
      if (timeout > 0) opts.push(`timeout: ${timeout}`);
      const call = `scrollUntil(${sel}, { ${opts.join(", ")} });`;
      lines.push(rawVar ? `${pad}const ${ident(rawVar, "_found")} = ${call}` : `${pad}${call}`);
      break;
    }
    case "typeInto": {
      const sel = nativeSelectorOf(p, "搜索");
      const textVal = String(p.text ?? "AutoJs6");
      const clear = bool(p, "clear", true);
      const submit = bool(p, "submit", false);
      const verify = bool(p, "verify", true);
      const timeout = Math.max(0, Math.round(num(p, "timeout", 5000)));
      const opts: string[] = [];
      if (!clear) opts.push("clear: false");
      if (submit) opts.push("submit: true");
      if (!verify) opts.push("verify: false");
      if (timeout > 0) opts.push(`timeout: ${timeout}`);
      const optArg = opts.length > 0 ? `, { ${opts.join(", ")} }` : "";
      lines.push(`${pad}typeInto(${sel}, ${q(textVal)}${optArg});`);
      break;
    }
    case "dismissPopups": {
      const arr = targetArrayJs(
        p.targets ?? "跳过, 关闭, 暂不, 以后再说, 取消, 我知道了",
        "content",
      );
      const once = bool(p, "once", false);
      const maxRounds = Math.max(1, Math.min(20, Math.round(num(p, "maxRounds", 3))));
      const timeout = Math.max(0, Math.round(num(p, "timeout", 800)));
      const opts = [`once: ${once}`];
      if (!once) opts.push(`maxRounds: ${maxRounds}`);
      if (timeout > 0) opts.push(`timeout: ${timeout}`);
      lines.push(`${pad}dismissPopups(${arr}, { ${opts.join(", ")} });`);
      break;
    }
    case "waitForStable": {
      const sel = nativeSelectorOf(p, "首页");
      const timeout = Math.max(500, Math.round(num(p, "timeout", 8000)));
      lines.push(`${pad}waitForStable(${sel}, ${timeout}).sync();`);
      break;
    }
    case "waitForGone": {
      const sel = nativeSelectorOf(p, "加载中");
      const timeout = Math.max(500, Math.round(num(p, "timeout", 10000)));
      lines.push(`${pad}waitForGone(${sel}, ${timeout}).sync();`);
      break;
    }
    case "launchAndWait": {
      const pkg = String(p.pkg ?? "").trim() || "com.tencent.mm";
      const timeout = Math.max(1000, Math.round(num(p, "timeout", 10000)));
      const bringToFront = bool(p, "bringToFront", true);
      const opts = [`timeout: ${timeout}`];
      if (!bringToFront) opts.push("bringToFront: false");
      lines.push(`${pad}launchAndWait(${q(pkg)}, { ${opts.join(", ")} });`);
      break;
    }
    case "backUntil": {
      const sel = nativeSelectorOf(p, "首页");
      const maxTimes = Math.max(1, Math.min(30, Math.round(num(p, "maxTimes", 5))));
      const delay = Math.max(100, Math.round(num(p, "delay", 600)));
      lines.push(`${pad}backUntil(${sel}, { maxTimes: ${maxTimes}, delay: ${delay} });`);
      break;
    }
    case "backToApp": {
      const pkg = String(p.pkg ?? "").trim() || "com.tencent.mm";
      const maxTimes = Math.max(1, Math.min(30, Math.round(num(p, "maxTimes", 5))));
      const delay = Math.max(100, Math.round(num(p, "delay", 600)));
      lines.push(`${pad}backToApp(${q(pkg)}, { maxTimes: ${maxTimes}, delay: ${delay} });`);
      break;
    }
    case "toggleNode": {
      const sel = nativeSelectorOf(p, "通知");
      const checked = bool(p, "checked", true);
      const timeout = Math.max(0, Math.round(num(p, "timeout", 5000)));
      lines.push(
        timeout > 0
          ? `${pad}toggle(${sel}, ${checked}, { timeout: ${timeout} });`
          : `${pad}toggle(${sel}, ${checked});`,
      );
      break;
    }
    case "selectClick": {
      const query = String(p.query ?? "").trim() || "clickable";
      const timeout = Math.max(0, Math.round(num(p, "timeout", 5000)));
      lines.push(
        timeout > 0
          ? `${pad}smartClick(select(${q(query)}), { timeout: ${timeout} });`
          : `${pad}smartClick(select(${q(query)}));`,
      );
      break;
    }
    case "swipe": {
      const duration = Math.max(1, num(p, "duration", 450));
      const dir = String(p.dir ?? "").trim();
      if (dir === "up") {
        lines.push(
          `${pad}swipe(Math.round(device.width * 0.5), Math.round(device.height * 0.75), Math.round(device.width * 0.5), Math.round(device.height * 0.28), ${duration});`,
        );
      } else if (dir === "down") {
        lines.push(
          `${pad}swipe(Math.round(device.width * 0.5), Math.round(device.height * 0.28), Math.round(device.width * 0.5), Math.round(device.height * 0.75), ${duration});`,
        );
      } else if (dir === "left") {
        lines.push(
          `${pad}swipe(Math.round(device.width * 0.82), Math.round(device.height * 0.5), Math.round(device.width * 0.18), Math.round(device.height * 0.5), ${duration});`,
        );
      } else if (dir === "right") {
        lines.push(
          `${pad}swipe(Math.round(device.width * 0.18), Math.round(device.height * 0.5), Math.round(device.width * 0.82), Math.round(device.height * 0.5), ${duration});`,
        );
      } else {
        lines.push(
          `${pad}swipe(${num(p, "x1", 500)}, ${num(p, "y1", 1500)}, ${num(p, "x2", 500)}, ${num(p, "y2", 600)}, ${duration});`,
        );
      }
      break;
    }
    case "ocr": {
      const engine = ["mlkit", "paddle", "rapid"].includes(expr(p, "engine", "rapid"))
        ? expr(p, "engine", "rapid")
        : "rapid";
      pushScreenCaptureLines(
        pushText,
        pad,
        id,
        [
          `const text_${id} = ocr.${engine}.recognizeText(image_${id});`,
          `console.log(Array.isArray(text_${id}) ? text_${id}.join("\\n") : text_${id});`,
        ],
        "OCR 截图返回空图像，已跳过识别",
      );
      break;
    }
    case "findColor":
      pushScreenCaptureLines(
        pushText,
        pad,
        id,
        [
          `const point_${id} = images.findColor(image_${id}, ${q(p.color || "#C6F36A")}, { region: [${num(p, "x", 0)}, ${num(p, "y", 0)}, ${num(p, "width", 500)}, ${num(p, "height", 500)}] });`,
          `if (point_${id}) console.log(point_${id});`,
        ],
        "找色截图返回空图像，已跳过",
      );
      break;
    case "findMultiColors":
      pushScreenCaptureLines(
        pushText,
        pad,
        id,
        [
          `const point_${id} = images.findMultiColors(image_${id}, ${q(p.color || "#C6F36A")}, [[${num(p, "dx", 8)}, ${num(p, "dy", 8)}, ${q(p.extraColor || "#FFFFFF")}]], { region: [0, 0, device.width, device.height] });`,
          `if (point_${id}) console.log(point_${id});`,
        ],
        "多点找色截图返回空图像，已跳过",
      );
      break;
    case "barcodeDetectAll":
      pushText(
        `${pad}const codes_${id} = barcode.detectAll();\n${pad}if (codes_${id}) {\n${pad}  for (const code_${id} of codes_${id}) console.log(code_${id} && code_${id}.getRawValue ? code_${id}.getRawValue() : code_${id});\n${pad}}`,
      );
      break;
    case "yoloDetect":
      pushText(`${pad}// YOLO 需要已启用的 Provider、模型目录与匹配的 AutoJs6 版本。`);
      pushText(
        `${pad}const detector_${id} = yolo.load(${q(p.modelDir || "./models/yolo11n")}, { component: ${q(p.component || "package/.ProviderService")}, device: "cpu" });`,
      );
      pushText(`${pad}try {`);
      pushScreenCaptureLines(
        pushText,
        `${pad}  `,
        id,
        [
          `const detections_${id} = detector_${id}.detect(image_${id});`,
          `console.log(detections_${id});`,
        ],
        "YOLO 截图返回空图像，已跳过检测",
      );
      pushText(`${pad}} finally {\n${pad}  detector_${id}.close();\n${pad}}`);
      break;
    case "if":
      lines.push(`${pad}if (${expr(p, "condition", "true")}) {`);
      renderSlot(block.body);
      if (block.else?.length) {
        lines.push(`${pad}} else {`);
        renderSlot(block.else);
      }
      lines.push(`${pad}}`);
      break;
    case "forOf":
      lines.push(`${pad}for (const ${ident(p.item, "item")} of ${expr(p, "list", "[]")}) {`);
      renderSlot(block.body);
      lines.push(`${pad}}`);
      break;
    case "whileGuard":
      lines.push(
        `${pad}for (let guard_${id} = 0; guard_${id} < ${Math.max(1, Math.min(100, num(p, "max", 10)))} && (${expr(p, "condition", "false")}); guard_${id} += 1) {`,
      );
      renderSlot(block.body);
      lines.push(`${pad}  sleep(${Math.max(100, num(p, "interval", 500))});`);
      lines.push(`${pad}}`);
      break;
    case "tryCatch":
      lines.push(`${pad}try {`);
      renderSlot(block.body);
      lines.push(`${pad}} catch (${ident(p.error, "error")}) {`);
      renderSlot(block.catch);
      lines.push(`${pad}}`);
      break;
    case "flow":
      lines.push(
        `${pad}flow.wait(${q(p.selector || "签到")}, ${Math.max(100, num(p, "timeout", 5000))}).click().catch((error) => console.warn(error.message));`,
      );
      break;
    case "mailSend":
      pushText(
        `${pad}// 需安装并启用 3-Stamp Mail 插件，并在插件页设置默认账户或先调用 mail.setDefault(...)。\n${pad}mail.send({ to: ${q(p.to || "")}, subject: ${q(p.subject || "AutoJs6")}, text: ${q(p.body || "运行完成")} });`,
      );
      break;
    case "rawJs":
      for (const line of String(p.code || "").split("\n")) {
        lines.push(`${pad}${line}`);
      }
      break;
    default:
      lines.push(`${pad}// 未支持的积木：${block.type}`);
      break;
  }

  ranges[block.id] = { startLine, endLine: lines.length };
}

export function generateCodeWithMap(project: Project): CodegenWithMapResult {
  const caps = analyzeProjectCapabilities(project);
  const lines: string[] = [
    '"use strict";',
    "",
    `// Generated for AutoJs6 ${project.targetVersion} / ${project.runtime}`,
    "// Verify optional plugin availability on the target device before running.",
    "",
  ];

  if (caps.needsScreenCapture) {
    lines.push(
      "let __screenCaptureReady = false;",
      "function __ensureScreenCapture() {",
      "  if (__screenCaptureReady) return true;",
      "  try {",
      "    const probe = images.captureScreen();",
      "    try {",
      "      if (probe) {",
      "        __screenCaptureReady = true;",
      "        return true;",
      "      }",
      "    } finally {",
      "      if (probe) probe.recycle();",
      "    }",
      "  } catch (e) {}",
      '  if (typeof requestScreenCapture === "function") {',
      "    try {",
      "      __screenCaptureReady = Boolean(requestScreenCapture(false));",
      "      return __screenCaptureReady;",
      "    } catch (e2) {}",
      "  }",
      "  return false;",
      "}",
      "",
    );
  }

  lines.push(caps.needsAsyncMain ? "async function main() {" : "function main() {");
  const blockRanges: Record<string, BlockLineRange> = {};

  const injectWaitFor = caps.needsAccessibility && !caps.hasExplicitWaitForAccessibility;
  if (injectWaitFor) {
    lines.push("  if (!auto.service) auto.waitFor();");
  }

  if (project.root.length === 0) {
    if (!injectWaitFor) lines.push("");
  } else {
    project.root.forEach((block, index) => {
      if (index > 0 || injectWaitFor) lines.push("");
      renderBlockLines(block, 1, lines, blockRanges);
    });
  }

  lines.push("}");
  lines.push("");

  if (project.modules.length > 0) {
    project.modules.forEach((module, modIndex) => {
      if (modIndex > 0) lines.push("");
      const params = (module.params ?? []).map((p) => ident(p, "arg")).join(", ");
      lines.push(`function ${ident(module.name, "module")}(${params}) {`);
      if (module.blocks.length === 0) {
        lines.push("");
      } else {
        for (const block of module.blocks) {
          renderBlockLines(block, 1, lines, blockRanges);
        }
      }
      lines.push("}");
    });
    lines.push("");
  }

  lines.push(caps.needsAsyncMain ? "main().catch((error) => console.error(error));" : "main();");
  lines.push("");

  return {
    code: lines.join("\n"),
    blockRanges,
  };
}

export function generateCode(project: Project): string {
  return generateCodeWithMap(project).code;
}

/**
 * Shifts mapped block ranges to the coordinate space of a script that had
 * helper lines injected before the generated body (see `wrapScriptWithGuards`).
 */
export function offsetBlockLineRanges(
  ranges: Record<string, BlockLineRange>,
  lineOffset: number,
): Record<string, BlockLineRange> {
  if (!lineOffset) return ranges;
  const shifted: Record<string, BlockLineRange> = {};
  for (const [id, range] of Object.entries(ranges)) {
    shifted[id] = {
      startLine: range.startLine + lineOffset,
      endLine: range.endLine + lineOffset,
    };
  }
  return shifted;
}
