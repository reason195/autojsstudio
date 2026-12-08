import type { Block, Project } from "./models";

const q = (value: unknown) => JSON.stringify(String(value ?? ""));
const ident = (value: unknown, fallback: string) => {
  const name = String(value || fallback).replace(/[^A-Za-z0-9_$]/g, "_");
  return /^[A-Za-z_$]/.test(name) ? name : `_${name}`;
};
const expr = (p: Block["params"], key: string, fallback: string) =>
  String(p?.[key] ?? fallback);
const num = (p: Block["params"], key: string, fallback: number) =>
  Number(p?.[key] ?? fallback);
const selectorOf = (p: Block["params"], fallbackText: string) =>
  p?.id ? `id(${q(p.id)})` : p?.desc ? `desc(${q(p.desc)})` : `text(${q(p?.text || fallbackText)})`;

function render(block: Block, depth = 1): string {
  const p = block.params ?? {};
  const pad = "  ".repeat(depth);
  const id = ident(block.id, "block");
  const body = (blocks: Block[] = []) =>
    blocks.map((b) => render(b, depth + 1)).join("\n");
  switch (block.type) {
    case "waitForAccessibility":
      return `${pad}auto.waitFor();`;
    case "sleep":
      return `${pad}sleep(${Math.max(0, num(p, "ms", 500))});`;
    case "keepAwake":
      return `${pad}device.keepAwake(${Math.max(1, num(p, "ms", 300000))});`;
    case "back":
      return `${pad}back();`;
    case "home":
      return `${pad}home();`;
    case "intent":
      return `${pad}app.startActivity({ action: "VIEW", data: ${q(p.url)} });`;
    case "clickSelector": {
      const selector = p.id
        ? `id(${q(p.id)})`
        : p.desc
          ? `desc(${q(p.desc)})`
          : `text(${q(p.text || "签到")})`;
      return `${pad}const node_${id} = ${selector}.findOne(${Math.max(0, num(p, "timeout", 3000))});\n${pad}if (node_${id}) {\n${pad}  if (node_${id}.clickable()) {\n${pad}    node_${id}.click();\n${pad}  } else {\n${pad}    const rect_${id} = node_${id}.bounds();\n${pad}    const cx_${id} = rect_${id}.centerX();\n${pad}    const cy_${id} = rect_${id}.centerY();\n${pad}    if (cx_${id} > 24 && cy_${id} > 72 && cy_${id} < device.height - 48) click(cx_${id}, cy_${id});\n${pad}  }\n${pad}}`;
    }
    case "launchApp": {
      if (p.packageName) {
        return `${pad}if (!app.launch(${q(p.packageName)})) throw new Error(${q(`无法启动应用：${p.packageName}`)});`;
      }
      const appName = String(p.appName || "设置");
      return `${pad}if (!app.launchApp(${q(appName)})) throw new Error(${q(`无法启动应用：${appName}`)});`;
    }
    case "waitForElement": {
      const selector = selectorOf(p, "签到");
      return `${pad}const wait_${id} = ${selector}.findOne(${Math.max(0, num(p, "timeout", 5000))});\n${pad}if (!wait_${id}) throw new Error(${q(`等待控件超时：${selector}`)});`;
    }
    case "inputText": {
      if (p.id) {
        return `${pad}const input_${id} = id(${q(p.id)}).findOne(${Math.max(0, num(p, "timeout", 3000))});\n${pad}if (!input_${id}) throw new Error(${q(`未找到输入框：${p.id}`)});\n${pad}input_${id}.setText(${q(p.text)});`;
      }
      return `${pad}setText(${q(p.text)});`;
    }
    case "clickPoint":
      return `${pad}click(${num(p, "x", 540)}, ${num(p, "y", 1200)});`;
    case "toast":
      return `${pad}toast(${q(p.message)});`;
    case "log":
      return `${pad}console.log(${q(p.message)});`;
    case "swipe":
      return `${pad}swipe(${num(p, "x1", 500)}, ${num(p, "y1", 1500)}, ${num(p, "x2", 500)}, ${num(p, "y2", 600)}, ${num(p, "duration", 450)});`;
    case "ocr": {
      const engine = ["mlkit", "paddle", "rapid"].includes(
        expr(p, "engine", "rapid"),
      )
        ? expr(p, "engine", "rapid")
        : "rapid";
      return `${pad}const image_${id} = images.captureScreen();\n${pad}try {\n${pad}  const text_${id} = ocr.${engine}.recognizeText(image_${id});\n${pad}  console.log(text_${id});\n${pad}} finally {\n${pad}  image_${id}.recycle();\n${pad}}`;
    }
    case "findColor":
      return `${pad}const image_${id} = images.captureScreen();\n${pad}try {\n${pad}  const point_${id} = images.findColor(image_${id}, ${q(p.color || "#C6F36A")}, { region: [${num(p, "x", 0)}, ${num(p, "y", 0)}, ${num(p, "width", 500)}, ${num(p, "height", 500)}] });\n${pad}  if (point_${id}) console.log(point_${id});\n${pad}} finally { image_${id}.recycle(); }`;
    case "findMultiColors":
      return `${pad}const image_${id} = images.captureScreen();\n${pad}try {\n${pad}  const point_${id} = images.findMultiColors(image_${id}, ${q(p.color || "#C6F36A")}, [[${num(p, "dx", 8)}, ${num(p, "dy", 8)}, ${q(p.extraColor || "#FFFFFF")}]], { region: [0, 0, device.width, device.height] });\n${pad}  if (point_${id}) console.log(point_${id});\n${pad}} finally { image_${id}.recycle(); }`;
    case "barcodeDetectAll":
      return `${pad}const codes_${id} = barcode.detectAll();\n${pad}codes_${id}.forEach((code) => console.log(code.getRawValue()));`;
    case "yoloDetect":
      return `${pad}// YOLO 需要已启用的 Provider、模型目录与匹配的 AutoJs6 版本。\n${pad}const detector_${id} = yolo.load(${q(p.modelDir || "./models/yolo11n")}, { component: ${q(p.component || "package/.ProviderService")}, device: "cpu" });\n${pad}try {\n${pad}  const image_${id} = images.captureScreen();\n${pad}  try { const detections_${id} = detector_${id}.detect(image_${id}); console.log(detections_${id}); } finally { image_${id}.recycle(); }\n${pad}} finally { detector_${id}.close(); }`;
    case "if":
      return `${pad}if (${expr(p, "condition", "true")}) {\n${body(block.body)}\n${pad}}${block.else?.length ? ` else {\n${body(block.else)}\n${pad}}` : ""}`;
    case "forOf":
      return `${pad}for (const ${ident(p.item, "item")} of ${expr(p, "list", "[]")}) {\n${body(block.body)}\n${pad}}`;
    case "whileGuard":
      return `${pad}for (let guard_${id} = 0; guard_${id} < ${Math.max(1, Math.min(100, num(p, "max", 10)))} && (${expr(p, "condition", "false")}); guard_${id} += 1) {\n${body(block.body)}\n${pad}  sleep(${Math.max(100, num(p, "interval", 500))});\n${pad}}`;
    case "tryCatch":
      return `${pad}try {\n${body(block.body)}\n${pad}} catch (${ident(p.error, "error")}) {\n${body(block.catch)}\n${pad}}`;
    case "flow":
      return `${pad}flow.wait(${q(p.selector || "签到")}, ${Math.max(100, num(p, "timeout", 5000))}).click().catch((error) => console.warn(error.message));`;
    case "mailSend":
      return `${pad}// 需安装并配置 3-Stamp Mail 插件；请按已启用插件文档补全账户。\n${pad}mail.send(${q(p.to || "")}, ${q(p.subject || "AutoJs6")}, ${q(p.body || "运行完成")});`;
    case "rawJs":
      return String(p.code || "")
        .split("\n")
        .map((line) => `${pad}${line}`)
        .join("\n");
    default:
      return `${pad}// 未支持的积木：${block.type}`;
  }
}

export function generateCode(project: Project): string {
  const root = project.root.map((block) => render(block)).join("\n\n");
  const modules = project.modules
    .map(
      (module) =>
        `function ${ident(module.name, "module")}(${(module.params ?? []).map((p) => ident(p, "arg")).join(", ")}) {\n${module.blocks.map((b) => render(b)).join("\n")}\n}`,
    )
    .join("\n\n");
  return `"use strict";\n\n// Generated for AutoJs6 ${project.targetVersion} / ${project.runtime}\n// Verify optional plugin availability on the target device before running.\n\nasync function main() {\n${root}\n}\n\n${modules ? `${modules}\n\n` : ""}main().catch((error) => console.error(error));\n`;
}
