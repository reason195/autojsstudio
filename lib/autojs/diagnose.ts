import type { DevicePlugins, Diagnostic, PluginName } from "./models";

const pluginRules: Array<[RegExp, PluginName, string]> = [
  [/\bocr\s*\./, "ocr", "OCR 引擎由独立插件提供"],
  [/\bbarcode\s*(?:\.|\()/, "barcode", "条码识别需要独立插件"],
  [
    /\bimages\s*\.\s*(?:findColor|findMultiColors|findImage|matchTemplate|clip)/,
    "opencv",
    "图像处理接口依赖 OpenCV 插件",
  ],
  [ /\byolo\s*\./, "yolo", "YOLO 需要启用 Provider 插件" ],
  [/\bflow\s*\./, "flow", "Flow API 需要 AutoJs6 6.8+"],
  [/\bmail\s*\./, "mail", "邮件模块由独立插件提供"],
  [/\bdocs\s*\./, "docs", "Docs API 需要对应插件或设备能力"],
];
const globals = new Set(
  "auto device images ocr barcode yolo flow mail docs app text desc id click swipe back home sleep setTimeout Promise console Math JSON Object Array String Number Boolean RegExp Error Date parseInt parseFloat isNaN undefined NaN true false null this const let var function return if else for while try catch finally throw new async await new of in typeof instanceof break continue do switch case default class extends super import from export log toast currentPackage currentActivity packageName require files engines colors dialogs http util context globalThis".split(
    /\s+/,
  ),
);

function codeOnly(source: string): string {
  return source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|(['"`])(?:\\.|(?!\1)[^\\])*?\1/g,
    (match) => match.replace(/[^\n]/g, " "),
  );
}
const lineAt = (source: string, index: number) =>
  source.slice(0, index).split("\n").length;

export function diagnoseScript(
  source: string,
  plugins: DevicePlugins,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const code = codeOnly(source);
  const constNames = new Map<string, number>();
  for (const match of code.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=/g))
    constNames.set(match[1], match.index ?? 0);
  for (const [name, declaration] of constNames) {
    const assign = new RegExp(
      `\\b${name}\\s*(?:\\+\\+|--|(?:\\+=|-=|\\*=|/=|%=)|=(?!=|>))`,
      "g",
    );
    for (const match of code.matchAll(assign)) {
      const pos = match.index ?? 0;
      if (pos === declaration + "const ".length) continue;
      diagnostics.push({
        severity: "ERROR",
        code: "CONST_REASSIGN",
        line: lineAt(source, pos),
        message: `const 变量 ${name} 被再次赋值；Rhino 2.0 会抛出 TypeError。`,
        fix: "若确需修改，请改为 let；否则使用新的 const 名称。",
      });
    }
  }
  for (const [pattern, plugin, note] of pluginRules) {
    const match = pattern.exec(code);
    if (!match) continue;
    const line = lineAt(source, match.index ?? 0);
    if (plugins[plugin] === "missing")
      diagnostics.push({
        severity: "ERROR",
        code: "PLUGIN_MISSING",
        line,
        message: `${note}：目标设备未安装或未启用。`,
        fix: "安装/启用对应插件，或改用已可用的接口。",
      });
    else if (plugins[plugin] === "unknown")
      diagnostics.push({
        severity: "WARN",
        code: "PLUGIN_UNKNOWN",
        line,
        message: `${note}：尚未读取目标设备插件清单。`,
        fix: "连接 MCP Bridge 并读取 device_info.plugins 后再运行。",
      });
  }
  const lines = code.split("\n");
  lines.forEach((line, i) => {
    if (/\bwhile\s*\(/.test(line)) {
      const tail = lines.slice(i, i + 12).join("\n");
      if (!/\bbreak\b/.test(tail) && !/\bsleep\s*\(|\.sleep\s*\(/.test(tail))
        diagnostics.push({
          severity: "WARN",
          code: "LOOP_GUARD",
          line: i + 1,
          message:
            "while 循环附近未发现 sleep 或 break，可能持续占用脚本线程。",
          fix: "优先使用有最大次数上限的 whileGuard，或增加等待与退出条件。",
        });
    }
  });
  const images = new Set<string>();
  for (const match of code.matchAll(
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*images\s*\.\s*(?:captureScreen|clip)\s*\(/g,
  ))
    images.add(match[1]);
  for (const image of images) {
    if (
      !new RegExp(
        `(?:\\b${image}\\s*\\.\\s*recycle\\s*\\(|images\\s*\\.\\s*recycle\\s*\\(\\s*${image}\\b)`,
      ).test(code)
    )
      diagnostics.push({
        severity: "WARN",
        code: "IMAGE_LEAK",
        message: `图像 ${image} 未发现配对 recycle()。`,
        fix: "将图像处理放入 try/finally，并在 finally 中调用 image.recycle()。",
      });
  }
  // Lightweight symbol heuristic: catch bare assignment targets only; not a full Rhino parser/type checker.
  const declared = new Set(
    [
      ...code.matchAll(/\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g),
    ].map((m) => m[1]),
  );
  for (const match of code.matchAll(/^\s*([A-Za-z_$][\w$]*)\s*=(?!=|>)/gm)) {
    const name = match[1];
    if (!declared.has(name) && !globals.has(name))
      diagnostics.push({
        severity: "WARN",
        code: "UNDECLARED_ASSIGNMENT",
        line: lineAt(source, match.index ?? 0),
        message: `可能对未声明变量 ${name} 赋值。`,
        fix: "使用 const/let 声明局部变量；本项为轻量启发式检查。",
      });
  }
  if (!diagnostics.length)
    diagnostics.push({
      severity: "WARN",
      code: "STATIC_LIMIT",
      message:
        "未发现当前规则覆盖的问题；此轻量扫描不是 Rhino AST 或运行时验证。",
      fix: "仍需在 AutoJs6 6.8+ 和目标插件环境中实际运行。",
    });
  return diagnostics;
}
