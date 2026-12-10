import type { Block, Project } from "./models";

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
const selectorOf = (p: Block["params"], fallbackText: string) =>
  p?.id ? `id(${q(p.id)})` : p?.desc ? `desc(${q(p.desc)})` : `text(${q(p?.text || fallbackText)})`;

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
        `${pad}const node_${id} = ${selector}.findOne(${Math.max(0, num(p, "timeout", 3000))});\n${pad}if (node_${id}) {\n${pad}  if (node_${id}.clickable()) {\n${pad}    node_${id}.click();\n${pad}  } else {\n${pad}    const rect_${id} = node_${id}.bounds();\n${pad}    const cx_${id} = rect_${id}.centerX();\n${pad}    const cy_${id} = rect_${id}.centerY();\n${pad}    if (cx_${id} > 24 && cy_${id} > 72 && cy_${id} < device.height - 48) click(cx_${id}, cy_${id});\n${pad}  }\n${pad}}`,
      );
      break;
    }
    case "launchApp": {
      if (p.packageName) {
        lines.push(
          `${pad}if (!app.launch(${q(p.packageName)})) throw new Error(${q(`无法启动应用：${p.packageName}`)});`,
        );
      } else {
        const appName = String(p.appName || "设置");
        lines.push(
          `${pad}if (!app.launchApp(${q(appName)})) throw new Error(${q(`无法启动应用：${appName}`)});`,
        );
      }
      break;
    }
    case "waitForElement": {
      const selector = selectorOf(p, "签到");
      pushText(
        `${pad}const wait_${id} = ${selector}.findOne(${Math.max(0, num(p, "timeout", 5000))});\n${pad}if (!wait_${id}) throw new Error(${q(`等待控件超时：${selector}`)});`,
      );
      break;
    }
    case "inputText": {
      if (p.id) {
        pushText(
          `${pad}const input_${id} = id(${q(p.id)}).findOne(${Math.max(0, num(p, "timeout", 3000))});\n${pad}if (!input_${id}) throw new Error(${q(`未找到输入框：${p.id}`)});\n${pad}input_${id}.setText(${q(p.text)});`,
        );
      } else {
        lines.push(`${pad}setText(${q(p.text)});`);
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
    case "swipe":
      lines.push(
        `${pad}swipe(${num(p, "x1", 500)}, ${num(p, "y1", 1500)}, ${num(p, "x2", 500)}, ${num(p, "y2", 600)}, ${num(p, "duration", 450)});`,
      );
      break;
    case "ocr": {
      const engine = ["mlkit", "paddle", "rapid"].includes(expr(p, "engine", "rapid"))
        ? expr(p, "engine", "rapid")
        : "rapid";
      pushText(
        `${pad}const image_${id} = images.captureScreen();\n${pad}try {\n${pad}  const text_${id} = ocr.${engine}.recognizeText(image_${id});\n${pad}  console.log(text_${id});\n${pad}} finally {\n${pad}  image_${id}.recycle();\n${pad}}`,
      );
      break;
    }
    case "findColor":
      pushText(
        `${pad}const image_${id} = images.captureScreen();\n${pad}try {\n${pad}  const point_${id} = images.findColor(image_${id}, ${q(p.color || "#C6F36A")}, { region: [${num(p, "x", 0)}, ${num(p, "y", 0)}, ${num(p, "width", 500)}, ${num(p, "height", 500)}] });\n${pad}  if (point_${id}) console.log(point_${id});\n${pad}} finally { image_${id}.recycle(); }`,
      );
      break;
    case "findMultiColors":
      pushText(
        `${pad}const image_${id} = images.captureScreen();\n${pad}try {\n${pad}  const point_${id} = images.findMultiColors(image_${id}, ${q(p.color || "#C6F36A")}, [[${num(p, "dx", 8)}, ${num(p, "dy", 8)}, ${q(p.extraColor || "#FFFFFF")}]], { region: [0, 0, device.width, device.height] });\n${pad}  if (point_${id}) console.log(point_${id});\n${pad}} finally { image_${id}.recycle(); }`,
      );
      break;
    case "barcodeDetectAll":
      pushText(
        `${pad}const codes_${id} = barcode.detectAll();\n${pad}codes_${id}.forEach((code) => console.log(code.getRawValue()));`,
      );
      break;
    case "yoloDetect":
      pushText(
        `${pad}// YOLO 需要已启用的 Provider、模型目录与匹配的 AutoJs6 版本。\n${pad}const detector_${id} = yolo.load(${q(p.modelDir || "./models/yolo11n")}, { component: ${q(p.component || "package/.ProviderService")}, device: "cpu" });\n${pad}try {\n${pad}  const image_${id} = images.captureScreen();\n${pad}  try { const detections_${id} = detector_${id}.detect(image_${id}); console.log(detections_${id}); } finally { image_${id}.recycle(); }\n${pad}} finally { detector_${id}.close(); }`,
      );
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
        `${pad}// 需安装并配置 3-Stamp Mail 插件；请按已启用插件文档补全账户。\n${pad}mail.send(${q(p.to || "")}, ${q(p.subject || "AutoJs6")}, ${q(p.body || "运行完成")});`,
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
  const lines: string[] = [
    '"use strict";',
    "",
    `// Generated for AutoJs6 ${project.targetVersion} / ${project.runtime}`,
    "// Verify optional plugin availability on the target device before running.",
    "",
    "async function main() {",
  ];
  const blockRanges: Record<string, BlockLineRange> = {};

  if (project.root.length === 0) {
    lines.push("");
  } else {
    project.root.forEach((block, index) => {
      if (index > 0) lines.push("");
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

  lines.push("main().catch((error) => console.error(error));");
  lines.push("");

  return {
    code: lines.join("\n"),
    blockRanges,
  };
}

export function generateCode(project: Project): string {
  return generateCodeWithMap(project).code;
}
