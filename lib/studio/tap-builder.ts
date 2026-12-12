import type { Block, BlockType } from "../autojs/models";
import { proposeSelectors, shortClass, shortId } from "../autojs/selector-codegen";
import type { UiNode, UiSnapshot } from "../mcp/ui-tree";
import { describeBlock } from "./block-editor";

export type TapPickMode = "box" | "ocr" | "ratio";

export type TapActionKind =
  | "click"
  | "ocrClick"
  | "browse"
  | "safeBack"
  | "crossReturn"
  | "anchor"
  | "inputText";

export type OnMissingPolicy = "skip" | "retry" | "pause";

export type GestureDirection = "right" | "left";

export type StudioGuards = {
  autoDismissPopups: boolean;
  pauseOnCaptcha: boolean;
  ratioCoords: boolean;
};

export const DEFAULT_STUDIO_GUARDS: StudioGuards = {
  autoDismissPopups: true,
  pauseOnCaptcha: true,
  ratioCoords: true,
};

export type BuildTapBlockOptions = {
  action: TapActionKind;
  node?: UiNode | null;
  snapshot?: UiSnapshot | null;
  /** Ratio coordinate [0..1, 0..1] used in ratio/ocr fallback mode. */
  ratioPoint?: [number, number];
  /** Stay/wait duration in seconds. */
  waitSec?: number;
  /** Input text when action === "inputText". */
  inputText?: string;
  /** Behavior when target is not found at runtime. */
  onMissing?: OnMissingPolicy;
  /** Bottom navigation bar horizontal swipe direction for cross-app return. */
  gestureDir?: GestureDirection;
  /** Host app package name for cross-app detection/return. */
  hostPackage?: string;
  /** Anchor expression to stop safeBack / verify return. */
  anchorExpr?: string;
};

export function formatNodeLabel(node: UiNode): string {
  const raw =
    node.text || node.desc || (node.id ? `#${shortId(node.id)}` : shortClass(node.className));
  return raw.replace(/\s+/g, " ").trim().slice(0, 28) || "控件";
}

export function computeNodeRatio(
  node: UiNode,
  screen?: { width: number; height: number },
): [number, number] {
  const sw = screen && screen.width > 0 ? screen.width : 1080;
  const sh = screen && screen.height > 0 ? screen.height : 2400;
  const b = node.bounds;
  const cx = b.right > b.left ? (b.left + b.right) / 2 : node.center[0];
  const cy = b.bottom > b.top ? (b.top + b.bottom) / 2 : node.center[1];
  const rx = Math.max(0.01, Math.min(0.99, Math.round((cx / sw) * 1000) / 1000));
  const ry = Math.max(0.01, Math.min(0.99, Math.round((cy / sh) * 1000) / 1000));
  return [rx, ry];
}

export function buildSelectorExprForNode(node: UiNode, allNodes: UiNode[]): string {
  const candidates = proposeSelectors(node, allNodes);
  const first = candidates.find((c) => c.strategy !== "bounds");
  if (first && first.expr) return first.expr;
  if (node.text.trim()) return `text(${JSON.stringify(node.text.trim())})`;
  if (node.desc.trim()) return `desc(${JSON.stringify(node.desc.trim())})`;
  if (node.id.trim()) return `id(${JSON.stringify(shortId(node.id.trim()))})`;
  return "";
}

/**
 * Builds a standard Project Block (fully compatible with existing codegen/storage)
 * from a zero-code tap action on a device layout box or screen point.
 */
export function buildTapBlock(options: BuildTapBlockOptions): {
  type: BlockType;
  params: Block["params"];
} {
  const {
    action,
    node = null,
    snapshot = null,
    waitSec = 2,
    inputText = "",
    onMissing = "skip",
    gestureDir = "right",
    hostPackage = "com.jingdong.app.mall",
    anchorExpr = "",
  } = options;

  const label = node ? formatNodeLabel(node) : "屏幕区域";
  const allNodes = snapshot?.nodes ?? [];
  const ratioPoint =
    options.ratioPoint ?? (node ? computeNodeRatio(node, snapshot?.screen) : [0.5, 0.5]);
  const [rxVal, ryVal] = ratioPoint;
  const waitMs = Math.max(0, Math.round(waitSec * 1000));

  if (action === "inputText" && node) {
    const textKey = node.text.trim();
    const idKey = node.id.trim() ? shortId(node.id.trim()) : "";
    const descKey = node.desc.trim();
    return {
      type: "inputText",
      params: {
        ...(idKey ? { id: idKey } : {}),
        ...(textKey ? { text: textKey } : {}),
        ...(!idKey && !textKey && descKey ? { desc: descKey } : {}),
        value: inputText.trim() || "示例文字",
        timeout: onMissing === "retry" ? 6000 : 3000,
      },
    };
  }

  if (action === "ocrClick") {
    const keyword = (node?.text || node?.desc || "").trim().slice(0, 12);
    const lines = [
      `// [TAP:ocrClick] 找字点击「${label}」(${Math.round(rxVal * 100)}%, ${Math.round(ryVal * 100)}%)`,
      `__smartTapImage(${JSON.stringify(keyword)}, ${rxVal}, ${ryVal});`,
      ...(waitMs > 0 ? [`sleep(${waitMs});`] : []),
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "browse") {
    const browseSec = Math.max(3, Math.round(waitSec || 15));
    const lines = [
      `// [TAP:browse] 安全区慢滑 ${browseSec} 秒（看到 +1 京豆/已完成 提前结束）`,
      `(function () {`,
      `  const endAt = Date.now() + ${browseSec * 1000};`,
      `  while (Date.now() < endAt) {`,
      `    __guardCheck();`,
      `    if (textContains("+1京豆").exists() || textContains("已完成").exists()) break;`,
      `    __safeScrollUp();`,
      `    sleep(random(2200, 3400));`,
      `  }`,
      `})();`,
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "crossReturn") {
    const staySec = Math.max(0, Math.round(waitSec || 10));
    const dirLabel = gestureDir === "left" ? "向左" : "向右";
    const lines = [
      `// [TAP:crossReturn] 跨 App 停留 ${staySec} 秒 → 底部手势条${dirLabel}横滑切回原 App`,
      `__waitAndReturn(${staySec}, ${JSON.stringify(gestureDir)}, ${JSON.stringify(hostPackage)}, ${JSON.stringify(anchorExpr)});`,
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "safeBack") {
    const lines = [
      `// [TAP:safeBack] 安全返回（检测锚点防多退）`,
      `__safeBackToAnchor(3, ${JSON.stringify(anchorExpr)});`,
      ...(waitMs > 0 ? [`sleep(${waitMs});`] : []),
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  if (action === "anchor") {
    const expr = node ? buildSelectorExprForNode(node, allNodes) : anchorExpr;
    const lines = [
      `// [TAP:anchor] 标记返回锚点「${label}」`,
      `// 锚点选择器: ${expr || "textMatches(/天天砸金蛋|做任务/)"}`,
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  // Default: click with bounds-center fallback to prevent H5/WebView false-positive node.click()
  const expr = node ? buildSelectorExprForNode(node, allNodes) : "";
  const findTimeout = onMissing === "retry" ? 6000 : 3000;
  if (!expr) {
    const lines = [
      `// [TAP:click] 比例坐标点「${label}」`,
      `click(__rx(${rxVal}), __ry(${ryVal}));`,
      ...(waitMs > 0 ? [`sleep(${waitMs});`] : []),
    ];
    return { type: "rawJs", params: { code: lines.join("\n") } };
  }

  const missingLine =
    onMissing === "pause"
      ? `    toastLog(${JSON.stringify(`未找到「${label}」，请手动处理后继续`)}); sleep(8000);`
      : `    // 未找到时跳过继续`;

  // 同一个控件在不同页面状态下可能只剩 desc / text / id 其中一种，逐级回退而不是一次没中就放弃。
  const fallbackExprs = node
    ? [
        node.desc.trim() ? `desc(${JSON.stringify(node.desc.trim())})` : "",
        node.text.trim() ? `text(${JSON.stringify(node.text.trim())})` : "",
        node.text.trim() ? `textContains(${JSON.stringify(node.text.trim().slice(0, 12))})` : "",
        node.id.trim() ? `id(${JSON.stringify(shortId(node.id.trim()))})` : "",
      ].filter((item) => item && item !== expr)
    : [];
  const uniqueFallbacks = fallbackExprs.filter((item, idx) => fallbackExprs.indexOf(item) === idx);

  const lines = [
    `// [TAP:click] 点击「${label}」`,
    `(function () {`,
    `  __guardCheck();`,
    `  var __el = null;`,
    `  try { __el = ${expr}.findOne(${findTimeout}); } catch (e) {}`,
    ...uniqueFallbacks.map(
      (item) => `  if (!__el) { try { __el = ${item}.findOne(1200); } catch (e) {} }`,
    ),
    `  if (__el) {`,
    `    __clickByBounds(__el);`,
    ...(waitMs > 0 ? [`    sleep(${waitMs});`] : []),
    `  } else {`,
    missingLine,
    `  }`,
    `})();`,
  ];
  return { type: "rawJs", params: { code: lines.join("\n") } };
}

/**
 * Translates any Block into plain, beginner-friendly Chinese copy without exposing raw code jargon.
 */
export function describeBlockHuman(block: Block): {
  title: string;
  subtitle: string;
  tag: string;
  tone: "accent" | "cyan" | "warn" | "neutral";
} {
  if (block.type === "rawJs") {
    const raw = typeof block.params?.code === "string" ? block.params.code : "";
    const firstLine = raw.split("\n")[0]?.trim() ?? "";
    if (firstLine.startsWith("// [TAP:crossReturn]")) {
      return {
        title: firstLine.replace("// [TAP:crossReturn]", "").trim(),
        subtitle: "底部手势条横滑切回 · 保留原任务栈",
        tag: "跨 App",
        tone: "warn",
      };
    }
    if (firstLine.startsWith("// [TAP:ocrClick]")) {
      return {
        title: firstLine.replace("// [TAP:ocrClick]", "").trim(),
        subtitle: "OCR 找字优先 + 比例坐标兜底",
        tag: "找字/坐标",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:browse]")) {
      return {
        title: firstLine.replace("// [TAP:browse]", "").trim(),
        subtitle: "安全区慢滑 · 自动清理挽留弹窗",
        tag: "慢滑",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:safeBack]")) {
      return {
        title: firstLine.replace("// [TAP:safeBack]", "").trim(),
        subtitle: "回到锚点即停，防止退过头",
        tag: "安全返回",
        tone: "warn",
      };
    }
    if (firstLine.startsWith("// [TAP:anchor]")) {
      return {
        title: firstLine.replace("// [TAP:anchor]", "").trim(),
        subtitle: "用于防多退和跨 App 切回校验",
        tag: "安全锚点",
        tone: "cyan",
      };
    }
    if (firstLine.startsWith("// [TAP:click]")) {
      return {
        title: firstLine.replace("// [TAP:click]", "").trim(),
        subtitle: "坐标居中点击，防 H5 点不中",
        tag: "点击",
        tone: "accent",
      };
    }
  }

  const base = describeBlock(block);
  const isControl = block.type === "if" || block.type === "flow";
  const isEnv =
    block.type === "waitForAccessibility" ||
    block.type === "keepAwake" ||
    block.type === "sleep" ||
    block.type === "toast" ||
    block.type === "log";
  return {
    title: base.title,
    subtitle: base.detail,
    tag: isControl ? "控制流" : isEnv ? "环境" : "步骤",
    tone: isControl ? "warn" : isEnv ? "cyan" : "accent",
  };
}

/**
 * Prepends lightweight runtime helper functions only when the generated code actually references
 * `__rx`, `__clickByBounds`, `__waitAndReturn`, `__smartTapImage`, `__safeScrollUp`, `__guardCheck`,
 * or `__safeBackToAnchor`. Keeps existing non-tap projects completely untouched.
 */
export function wrapScriptWithGuards(code: string, guards: StudioGuards): string {
  const needsHelpers =
    /__rx\(|__ry\(|__clickByBounds\(|__waitAndReturn\(|__smartTapImage\(|__safeScrollUp\(|__guardCheck\(|__safeBackToAnchor\(/.test(
      code,
    );

  if (!needsHelpers) return code;

  const helperLines: string[] = [
    "// === Studio 自动注入防翻车运行时助手 ===",
    "function __rx(r) { return Math.round(device.width * r); }",
    "function __ry(r) { return Math.round(device.height * r); }",
    "function __safeScrollUp() { swipe(__rx(0.5), __ry(0.72), __rx(0.5), __ry(0.32), 550); }",
    "function __clickByBounds(node) {",
    "  if (!node) return false;",
    "  var b = node.bounds();",
    "  if (b && b.centerX() > 0 && b.width() > 0) { click(b.centerX(), b.centerY()); return true; }",
    "  return node.click();",
    "}",
    "function __smartTapImage(keyword, rxVal, ryVal) {",
    '  if (keyword && typeof ocr !== "undefined") {',
    "    try {",
    "      var res = ocr.detect();",
    "      for (var i = 0; res && i < res.length; i++) {",
    "        if (res[i].label && res[i].label.indexOf(keyword) >= 0 && res[i].bounds) {",
    "          click(res[i].bounds.centerX(), res[i].bounds.centerY());",
    "          return true;",
    "        }",
    "      }",
    "    } catch (e) {}",
    "  }",
    "  click(__rx(rxVal), __ry(ryVal));",
    "  return true;",
    "}",
    "function __guardCheck() {",
  ];

  if (guards.pauseOnCaptcha) {
    helperLines.push("  if (textMatches(/安全验证|向右滑动|拼图验证/).exists()) {");
    helperLines.push('    toastLog("检测到安全验证，已暂停等待手动处理");');
    helperLines.push("    sleep(8000);");
    helperLines.push("  }");
  }
  if (guards.autoDismissPopups) {
    helperLines.push(
      "  var pop = textMatches(/放弃优惠|狠心离开|残忍离开|确认离开|开心收下|我知道了/).findOnce();",
    );
    helperLines.push("  if (pop) { __clickByBounds(pop); sleep(800); }");
  }
  helperLines.push("}");

  helperLines.push(
    "function __swipeBottomBar(dir) {",
    "  var y = __ry(0.985);",
    '  var fromX = dir === "left" ? __rx(0.82) : __rx(0.18);',
    '  var toX = dir === "left" ? __rx(0.18) : __rx(0.82);',
    "  gesture(260, [fromX, y], [toX, y]);",
    "  sleep(1100);",
    "}",
    "function __safeBackToAnchor(maxTries, anchorText) {",
    "  var limit = maxTries || 3;",
    "  for (var i = 0; i < limit; i++) {",
    "    if (anchorText && textContains(anchorText).exists()) return true;",
    "    back();",
    "    sleep(1200);",
    "    __guardCheck();",
    "  }",
    "  return false;",
    "}",
    "function __waitAndReturn(staySec, dir, hostPkg, anchorText) {",
    "  var endAt = Date.now() + (staySec || 10) * 1000;",
    "  while (Date.now() < endAt) {",
    "    __guardCheck();",
    "    __safeScrollUp();",
    "    sleep(2200);",
    "  }",
    "  var retBtn = textMatches(/已完成|立即返回|返回领取|去领取/i).findOnce();",
    "  if (retBtn) { __clickByBounds(retBtn); sleep(1200); }",
    "  if (hostPkg && currentPackage() !== hostPkg) {",
    '    __swipeBottomBar(dir || "right");',
    "  }",
    "  if (hostPkg && currentPackage() !== hostPkg) {",
    '    __swipeBottomBar(dir === "left" ? "right" : "left");',
    "  }",
    "  __guardCheck();",
    "  if (anchorText) __safeBackToAnchor(2, anchorText);",
    "}",
    "",
  );

  return `${helperLines.join("\n")}\n${code}`;
}
