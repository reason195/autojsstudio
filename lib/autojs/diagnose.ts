import { parse } from "acorn";
import { analyze } from "eslint-scope";
import type { DevicePlugins, Diagnostic, PluginName } from "./models";

type JsNode = {
  type: string;
  start: number;
  end: number;
  loc?: { start: { line: number; column: number } };
  [key: string]: unknown;
};
type ParentMap = WeakMap<JsNode, JsNode>;

const autoJsGlobals = new Set(
  `auto autojs automator device images ocr barcode yolo flow mail docs app ai alarms audio base64 canvas Canvas Color colors compose continuation coroutine crypto cvt debugging dialogs engines epub events execution files floaty fmt gallery http i18n imgui installer isNullish jsox keys KeyEvent KeyCode media mediainfo memory mime nanoid notice mlkit paddle gmlkit opencc pangu pdf pinyin pinyin4j plugins powerManager power_manager qrcode recorder rhino s13n sensors settings shizuku species speech sqlite storages sharedPreferences sysprops tasks threads timers tts ui util video web webview WebSocket widget work workManager work_manager xlsx zip zips digest encryption okhttp build intent Intent Uri System Arrayx Mathx Numberx e4x xml json ResultAdapter text textContains textMatches textMatch textStartsWith textEndsWith desc descContains descMatches descMatch descStartsWith descEndsWith id idContains idMatches idMatch idEndsWith idStartsWith className classNameContains classNameStartsWith classNameEndsWith classNameMatches classNameMatch packageName packageNameContains packageNameStartsWith packageNameEndsWith packageNameMatches packageNameMatch content contentContains contentStartsWith contentEndsWith contentMatches contentMatch bounds boundsInside boundsContains boundsOverlaps clickable checkable checked selected enabled focusable focused scrollable longClickable visibleToUser editable drawingOrder depth indexInParent row rowSpan column columnSpan selector select pickup detect existsAll existsOne UiSelector UiObject UiObjectCollection click longClick swipe scroll scrollUp scrollDown scrollForward scrollBackward gesture gestures back home recents notifications quickSettings powerDialog splitScreen lockScreen press input paste copy cut selectAll sleep wait waitAsync waitThenClick clickWait waitThenClickBounds clickBoundsWait waitForStable waitForStableThenClick clickWhenStable waitForStableThenClickBounds clickBoundsWhenStable clickWhenStableAfter clickBoundsWhenStableAfter waitForVisible waitForHidden waitForGone smartClick smartClickBounds clickIfExists clickBoundsIfExists clickAny clickBoundsAny findAny scrollUntil typeInto dismissPopups collectList launchAndWait backUntil backToApp toggle random setText requestScreenCapture requestScreenCaptureAsync stopScreenCapture setScreenMetrics findColor findColorInRegion findColorEquals findMultiColors findImage findImageInRegion waitForActivity waitForPackage openAppSetting viewFile editFile uninstall shell su RootShell RootAutomator root context activity runtime currentPackage currentActivity currentComponent launchPackage getPackageName getAppName toast toastLog log err console openConsole clearConsole showConsole hideConsole getClip setClip requiresApi requiresAutojsVersion require importClass importPackage Packages java javax javafx android com org edu net JavaAdapter JavaImporter global globalThis Continuation exit isStopped isRunning captureScreen launch launchApp WIDTH HEIGHT cX cY cYx cXy $mail $ocr $images $files $http $ui $dialogs $events $threads $timers $storages $engines $crypto $base64 $shell $app $device $console $floaty $sensors $media $power_manager $settings $plugins $zip $zips setTimeout clearTimeout setInterval clearInterval Promise Math JSON Object Array String Number Boolean RegExp Error TypeError ReferenceError SyntaxError RangeError Date parseInt parseFloat isNaN isFinite Infinity NaN undefined Symbol BigInt Map Set WeakMap WeakSet ArrayBuffer DataView Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array Reflect Proxy Intl Function eval arguments decodeURI decodeURIComponent encodeURI encodeURIComponent escape unescape print gc __guardCheck __clickByBounds __clickRatioFallback __rx __ry __safeScrollUp __swipeDir __smartTapImage __waitAndReturn __safeBackToAnchor __matchesAnchor __hasAnyText __anchorExpr __RATIO_COORDS_ENABLED __INITIAL_HOST_PKG __getInitialHostPkg __ensureScreenCapture __screenCaptureReady __isSelectorMethod __applySelectorPart __swipeBottomBar __isWebViewNode __inSafeClickBounds __SELF_PKG_RE __isSelfPkg __screenSize __isInScreen __findVisibleOne __findNearAnchor __hasActiveCountdown __waitCountdown`.split(
    /\s+/,
  ),
);

const dangerousShadowGlobals = new Set(
  `text textContains textMatches textMatch desc descContains descMatches descMatch id idMatches idMatch className classNameMatches classNameMatch packageName selector select pickup detect click longClick swipe scroll back home sleep toast log smartClick clickIfExists clickAny scrollUntil typeInto dismissPopups toggle auto autojs flow ai images files http threads timers ui dialogs app device console engines storages`.split(
    /\s+/,
  ),
);

const MATCHES_SELECTOR_NAMES = new Set([
  "textMatches",
  "descMatches",
  "contentMatches",
  "idMatches",
  "classNameMatches",
]);

const REGEX_META_RE = /[\^$.*+?[\](){}|\\]/;

const pluginMessages: Record<PluginName, string> = {
  ocr: "OCR 引擎由独立插件提供（ML Kit / Paddle / Rapid OCR）",
  barcode: "条码识别需要独立插件（ML Kit Barcode）",
  opencv: "图像处理接口依赖 OpenCV 插件",
  yolo: "YOLO 需要启用 Provider 插件",
  flow: "Flow 异步动作链需要 AutoJs6 6.8+",
  mail: "邮件模块由独立插件提供（3-Stamp Mail）",
  docs: "Docs API 需要 Offline Docs 离线文档插件或设备能力",
};
const modulePlugins = new Set<PluginName>(["ocr", "barcode", "yolo", "flow", "mail", "docs"]);

function isNode(value: unknown): value is JsNode {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as JsNode).type === "string" &&
    typeof (value as JsNode).start === "number" &&
    typeof (value as JsNode).end === "number"
  );
}

function childNodes(node: JsNode): JsNode[] {
  const children: JsNode[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "start" || key === "end") continue;
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) children.push(item);
    } else if (isNode(value)) {
      children.push(value);
    }
  }
  return children;
}

function walk(node: JsNode, visit: (node: JsNode) => void, parents?: ParentMap): void {
  visit(node);
  for (const child of childNodes(node)) {
    parents?.set(child, node);
    walk(child, visit, parents);
  }
}

function lineOf(node: JsNode, source: string): number {
  return node.loc?.start.line ?? source.slice(0, node.start).split("\n").length;
}

function identifier(node: unknown): JsNode | undefined {
  return isNode(node) && node.type === "Identifier" ? node : undefined;
}

function staticPropertyName(node: JsNode): string | undefined {
  if (node.computed) {
    const property = node.property;
    return isNode(property) && property.type === "Literal" && typeof property.value === "string"
      ? property.value
      : undefined;
  }
  const property = node.property;
  return isNode(property) && property.type === "Identifier" ? String(property.name) : undefined;
}

function rootIdentifier(node: unknown): JsNode | undefined {
  if (!isNode(node)) return undefined;
  if (node.type === "ChainExpression") return rootIdentifier(node.expression);
  if (node.type === "CallExpression" || node.type === "NewExpression")
    return rootIdentifier(node.callee);
  if (node.type === "MemberExpression") return rootIdentifier(node.object);
  return identifier(node);
}

function readIdentifierName(node: JsNode | undefined): string | undefined {
  return typeof node?.name === "string" ? node.name : undefined;
}

function functionLike(node: JsNode): boolean {
  return ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(
    node.type,
  );
}

function loopLike(node: JsNode): boolean {
  return [
    "WhileStatement",
    "DoWhileStatement",
    "ForStatement",
    "ForInStatement",
    "ForOfStatement",
  ].includes(node.type);
}

function isCall(node: JsNode, name: string): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (!isNode(callee)) return false;
  if (callee.type === "Identifier") return name === "sleep" && callee.name === name;
  return (
    callee.type === "MemberExpression" &&
    name === "sleep" &&
    readIdentifierName(identifier(callee.object)) === "threads" &&
    staticPropertyName(callee) === name
  );
}

function containsWaitOrYield(node: JsNode): boolean {
  let found = false;
  const visit = (current: JsNode) => {
    if (found) return;
    if (current !== node && functionLike(current)) return;
    if (current.type === "AwaitExpression" || isCall(current, "sleep")) {
      found = true;
      return;
    }
    for (const child of childNodes(current)) visit(child);
  };
  visit(node);
  return found;
}

function isAlwaysTruthy(node: unknown): boolean {
  if (!isNode(node) || node.type !== "Literal") return false;
  const value = node.value;
  return (
    value === true ||
    (typeof value === "number" && value !== 0) ||
    (typeof value === "string" && value.length > 0)
  );
}

type LoopFlow = {
  exitsLoop: boolean;
  continuesLoop: boolean;
  fallsThrough: boolean;
};

const fallsThroughFlow: LoopFlow = {
  exitsLoop: false,
  continuesLoop: false,
  fallsThrough: true,
};

function mergeLoopFlows(...flows: LoopFlow[]): LoopFlow {
  return flows.reduce<LoopFlow>(
    (merged, flow) => ({
      exitsLoop: merged.exitsLoop || flow.exitsLoop,
      continuesLoop: merged.continuesLoop || flow.continuesLoop,
      fallsThrough: merged.fallsThrough || flow.fallsThrough,
    }),
    { exitsLoop: false, continuesLoop: false, fallsThrough: false },
  );
}

function loopFlow(node: JsNode): LoopFlow {
  if (functionLike(node) || loopLike(node) || node.type === "SwitchStatement")
    return fallsThroughFlow;
  if (node.type === "ReturnStatement" || node.type === "ThrowStatement")
    return { exitsLoop: true, continuesLoop: false, fallsThrough: false };
  if (node.type === "BreakStatement")
    return node.label
      ? fallsThroughFlow
      : { exitsLoop: true, continuesLoop: false, fallsThrough: false };
  if (node.type === "ContinueStatement")
    return node.label
      ? fallsThroughFlow
      : { exitsLoop: false, continuesLoop: true, fallsThrough: false };
  if (node.type === "BlockStatement" && Array.isArray(node.body)) {
    let flow = fallsThroughFlow;
    for (const statement of node.body as JsNode[]) {
      if (!flow.fallsThrough) break;
      const next = loopFlow(statement);
      flow = {
        exitsLoop: flow.exitsLoop || next.exitsLoop,
        continuesLoop: flow.continuesLoop || next.continuesLoop,
        fallsThrough: next.fallsThrough,
      };
    }
    return flow;
  }
  if (node.type === "IfStatement") {
    const consequent = isNode(node.consequent) ? loopFlow(node.consequent) : fallsThroughFlow;
    const alternate = isNode(node.alternate) ? loopFlow(node.alternate) : fallsThroughFlow;
    return mergeLoopFlows(consequent, alternate);
  }
  if (node.type === "TryStatement") {
    const tried = isNode(node.block) ? loopFlow(node.block) : fallsThroughFlow;
    const caught =
      isNode(node.handler) && isNode(node.handler.body) ? loopFlow(node.handler.body) : undefined;
    const bodyFlow = caught ? mergeLoopFlows(tried, caught) : tried;
    if (!isNode(node.finalizer)) return bodyFlow;
    const finalFlow = loopFlow(node.finalizer);
    return {
      exitsLoop: finalFlow.exitsLoop || (finalFlow.fallsThrough && bodyFlow.exitsLoop),
      continuesLoop: finalFlow.continuesLoop || (finalFlow.fallsThrough && bodyFlow.continuesLoop),
      fallsThrough: finalFlow.fallsThrough && bodyFlow.fallsThrough,
    };
  }
  return fallsThroughFlow;
}

function isSafeIntegerLiteral(node: unknown): node is JsNode {
  return (
    isNode(node) &&
    node.type === "Literal" &&
    typeof node.value === "number" &&
    Number.isSafeInteger(node.value)
  );
}

function writesIdentifier(node: JsNode, name: string): boolean {
  let found = false;
  walk(node, (current) => {
    if (found) return;
    if (current.type === "AssignmentExpression" && identifier(current.left)?.name === name)
      found = true;
    else if (current.type === "UpdateExpression" && identifier(current.argument)?.name === name)
      found = true;
    else if (current.type === "ForInStatement" || current.type === "ForOfStatement") {
      if (identifier(current.left)?.name === name) found = true;
    }
  });
  return found;
}

function isProvablyBoundedFor(node: JsNode): boolean {
  if (
    node.type !== "ForStatement" ||
    !isNode(node.init) ||
    node.init.type !== "VariableDeclaration"
  )
    return false;
  const declarations = node.init.declarations;
  if (!Array.isArray(declarations) || declarations.length !== 1) return false;
  const declaration = declarations[0] as JsNode;
  const name = identifier(declaration.id);
  if (
    !name ||
    !isSafeIntegerLiteral(declaration.init) ||
    !isNode(node.test) ||
    node.test.type !== "BinaryExpression"
  )
    return false;
  const left = identifier(node.test.left);
  const right = node.test.right;
  if (left?.name !== name.name || !isSafeIntegerLiteral(right)) return false;
  if (isNode(node.body) && writesIdentifier(node.body, String(name.name))) return false;
  if (!isNode(node.update)) return false;
  if (node.update.type === "UpdateExpression") {
    const target = identifier(node.update.argument);
    const op = node.update.operator;
    return (
      target?.name === name.name &&
      ((["<", "<="].includes(String(node.test.operator)) && op === "++") ||
        ([">", ">="].includes(String(node.test.operator)) && op === "--"))
    );
  }
  if (
    node.update.type === "AssignmentExpression" &&
    ["+=", "-="].includes(String(node.update.operator))
  ) {
    const target = identifier(node.update.left);
    return (
      target?.name === name.name &&
      isSafeIntegerLiteral(node.update.right) &&
      Number(node.update.right.value) > 0 &&
      ((["<", "<="].includes(String(node.test.operator)) && node.update.operator === "+=") ||
        ([">", ">="].includes(String(node.test.operator)) && node.update.operator === "-="))
    );
  }
  return false;
}

function isProvablyFiniteLoop(node: JsNode): boolean {
  if (isProvablyBoundedFor(node)) return true;
  if (
    node.type === "ForOfStatement" &&
    isNode(node.right) &&
    node.right.type === "ArrayExpression"
  ) {
    const elements = node.right.elements;
    return (
      Array.isArray(elements) &&
      elements.every((element) => !isNode(element) || element.type !== "SpreadElement")
    );
  }
  return false;
}

function hasGuaranteedLoopExit(node: JsNode): boolean {
  const body = node.body;
  if (!isNode(body)) return false;
  const flow = loopFlow(body);
  return flow.exitsLoop && !flow.continuesLoop && !flow.fallsThrough;
}

function statementTerminatesList(node: JsNode): boolean {
  if (
    ["ReturnStatement", "ThrowStatement", "BreakStatement", "ContinueStatement"].includes(node.type)
  )
    return true;
  if (node.type === "BlockStatement" && Array.isArray(node.body))
    return (node.body as JsNode[]).some(statementTerminatesList);
  if (node.type === "IfStatement")
    return (
      isNode(node.consequent) &&
      isNode(node.alternate) &&
      statementTerminatesList(node.consequent) &&
      statementTerminatesList(node.alternate)
    );
  if (node.type === "TryStatement") {
    if (isNode(node.finalizer) && statementTerminatesList(node.finalizer)) return true;
    if (isNode(node.block) && statementTerminatesList(node.block))
      return (
        !isNode(node.handler) ||
        (isNode(node.handler.body) && statementTerminatesList(node.handler.body))
      );
  }
  return false;
}

function listStatements(node: JsNode): JsNode[] | undefined {
  if ((node.type === "Program" || node.type === "BlockStatement") && Array.isArray(node.body))
    return node.body as JsNode[];
  if (node.type === "SwitchCase" && Array.isArray(node.consequent))
    return node.consequent as JsNode[];
  return undefined;
}

function isImageAllocation(node: unknown): boolean {
  if (!isNode(node) || node.type !== "CallExpression" || !isNode(node.callee)) return false;
  return (
    node.callee.type === "MemberExpression" &&
    readIdentifierName(rootIdentifier(node.callee)) === "images" &&
    ["captureScreen", "clip"].includes(String(staticPropertyName(node.callee)))
  );
}

function isReleaseCall(node: JsNode, name: string, refStarts: Set<number>): boolean {
  if (
    node.type !== "CallExpression" ||
    !isNode(node.callee) ||
    node.callee.type !== "MemberExpression"
  )
    return false;
  if (staticPropertyName(node.callee) !== "recycle") return false;
  const object = identifier(node.callee.object);
  if (object?.name === name && refStarts.has(object.start)) return true;
  const root = readIdentifierName(rootIdentifier(node.callee));
  const args = node.arguments;
  return (
    root === "images" &&
    Array.isArray(args) &&
    isNode(args[0]) &&
    args[0].type === "Identifier" &&
    args[0].name === name &&
    refStarts.has(args[0].start)
  );
}

function isImageTruthyCheck(test: unknown, name: string, refs: Set<number>): boolean {
  if (!isNode(test)) return false;
  const isTargetRef = (node: unknown) => {
    const idNode = identifier(node);
    return Boolean(idNode && idNode.name === name && refs.has(idNode.start));
  };
  if (isTargetRef(test)) return true;
  if (
    test.type === "CallExpression" &&
    identifier(test.callee)?.name === "Boolean" &&
    Array.isArray(test.arguments) &&
    test.arguments.length === 1 &&
    isTargetRef(test.arguments[0])
  ) {
    return true;
  }
  if (test.type === "BinaryExpression" && (test.operator === "!=" || test.operator === "!==")) {
    const isNullish = (node: unknown) =>
      isNode(node) &&
      ((node.type === "Literal" && node.value === null) ||
        (node.type === "Identifier" && node.name === "undefined"));
    return (
      (isTargetRef(test.left) && isNullish(test.right)) ||
      (isTargetRef(test.right) && isNullish(test.left))
    );
  }
  return false;
}

function statementEnsuresRelease(node: JsNode, name: string, refs: Set<number>): boolean {
  if (node.type === "ExpressionStatement" && isNode(node.expression))
    return isReleaseCall(node.expression, name, refs);
  if (node.type === "BlockStatement" && Array.isArray(node.body))
    return blockEnsuresRelease(node.body as JsNode[], name, refs);
  if (node.type === "IfStatement") {
    if (isNode(node.consequent) && !node.alternate && isImageTruthyCheck(node.test, name, refs)) {
      return statementEnsuresRelease(node.consequent, name, refs);
    }
    return (
      isNode(node.consequent) &&
      isNode(node.alternate) &&
      statementEnsuresRelease(node.consequent, name, refs) &&
      statementEnsuresRelease(node.alternate, name, refs)
    );
  }
  if (node.type === "TryStatement") {
    if (isNode(node.finalizer)) return statementEnsuresRelease(node.finalizer, name, refs);
    return (
      isNode(node.block) &&
      statementEnsuresRelease(node.block, name, refs) &&
      (!isNode(node.handler) ||
        (isNode(node.handler.body) && statementEnsuresRelease(node.handler.body, name, refs)))
    );
  }
  if (node.type === "LabeledStatement" && isNode(node.body))
    return statementEnsuresRelease(node.body, name, refs);
  return false;
}

function hasAbruptExit(node: JsNode): boolean {
  if (
    ["ReturnStatement", "ThrowStatement", "BreakStatement", "ContinueStatement"].includes(node.type)
  )
    return true;
  if (functionLike(node)) return false;
  return childNodes(node).some(hasAbruptExit);
}

function blockEnsuresRelease(statements: JsNode[], name: string, refs: Set<number>): boolean {
  for (const statement of statements) {
    if (statementEnsuresRelease(statement, name, refs)) return true;
    if (hasAbruptExit(statement)) return false;
  }
  return false;
}

type ScopeVariable = ReturnType<typeof analyze>["scopes"][number]["variables"][number];

type StatementContext = {
  container: JsNode;
  body: JsNode[];
  index: number;
};

function statementContext(node: JsNode, parents: ParentMap): StatementContext | undefined {
  let child = node;
  let parent = parents.get(child);
  while (parent && parent.type !== "BlockStatement" && parent.type !== "Program") {
    child = parent;
    parent = parents.get(child);
  }
  if (!parent || !Array.isArray(parent.body)) return undefined;
  const body = parent.body as JsNode[];
  const index = body.indexOf(child);
  return index < 0 ? undefined : { container: parent, body, index };
}

function imageMayBeOverwrittenBeforeCleanup(
  allocation: JsNode,
  id: JsNode,
  name: string,
  variable: ScopeVariable | undefined,
  refs: Set<number>,
  parents: ParentMap,
): boolean {
  if (!variable) return false;
  const allocationContext = statementContext(allocation, parents);
  for (const reference of variable.references) {
    const write = reference.identifier;
    if (!reference.isWrite() || write.start === id.start || write.start <= allocation.end) continue;
    const writeContext = statementContext(write as unknown as JsNode, parents);
    if (
      !allocationContext ||
      !writeContext ||
      allocationContext.container !== writeContext.container
    )
      return true;
    if (allocationContext.index === writeContext.index) return true;
    if (writeContext.index < allocationContext.index) continue;
    const between = allocationContext.body.slice(allocationContext.index + 1, writeContext.index);
    if (!blockEnsuresRelease(between, name, refs)) return true;
  }
  return false;
}

function allocatedImageHasCleanup(
  declarator: JsNode,
  name: string,
  refs: Set<number>,
  parents: ParentMap,
): boolean {
  let child = declarator;
  let parent = parents.get(child);
  while (parent) {
    if (parent.type === "TryStatement" && parent.block === child && isNode(parent.finalizer))
      if (statementEnsuresRelease(parent.finalizer, name, refs)) return true;
    child = parent;
    parent = parents.get(child);
  }

  // Accept a normal-path release only when every explicit return/throw/break branch before it is absent.
  // Exceptions raised by arbitrary host APIs are not modeled; try/finally is the only exception-safe form.
  const ctx = statementContext(declarator, parents);
  return Boolean(ctx && blockEnsuresRelease(ctx.body.slice(ctx.index + 1), name, refs));
}

export function diagnoseScript(source: string, plugins: DevicePlugins): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  let ast: JsNode;
  try {
    ast = parse(source, {
      ecmaVersion: "latest",
      sourceType: "script",
      locations: true,
      ranges: true,
      allowHashBang: true,
    }) as unknown as JsNode;
  } catch (error) {
    const parseError = error as { message?: string; loc?: { line?: number } };
    return [
      {
        severity: "ERROR",
        code: "JS_PARSE_ERROR",
        line: parseError.loc?.line,
        message: `无法解析 JavaScript：${parseError.message ?? "语法错误"}`,
        fix: "先修复语法错误；解析器通过也不代表 AutoJs6 Rhino 一定支持对应语法。",
      },
    ];
  }

  let scopeManager: ReturnType<typeof analyze> | undefined;
  try {
    scopeManager = analyze(ast, {
      ecmaVersion: 2022,
      sourceType: "script",
      optimistic: true,
      ignoreEval: true,
      impliedStrict: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "作用域分析失败";
    diagnostics.push({
      severity: "WARN",
      code: "SCOPE_ANALYSIS_LIMIT",
      message: `作用域分析未完成：${message}`,
      fix: "动态 with/eval 等结构可能超出静态分析边界；请在 AutoJs6 目标引擎中验证。",
    });
  }

  const parents: ParentMap = new WeakMap();
  const nodes: JsNode[] = [];
  walk(ast, (node) => nodes.push(node), parents);

  const variables = scopeManager?.scopes.flatMap((scope) => scope.variables) ?? [];
  for (const variable of variables) {
    const isConst = variable.defs.some(
      (definition) =>
        definition.type === "Variable" &&
        (definition.parent?.kind === "const" || definition.node?.parent?.kind === "const"),
    );
    if (!isConst) continue;
    for (const reference of variable.references) {
      if (reference.isWrite() && !reference.init) {
        diagnostics.push({
          severity: "ERROR",
          code: "CONST_REASSIGN",
          line: reference.identifier.loc?.start.line,
          message: `const 变量 ${variable.name} 被再次赋值；目标 Rhino 行为需用 AutoJs6 实际引擎复测。`,
          fix: "若确需修改，请改为 let；否则使用新的 const 名称。",
        });
      }
    }
  }

  for (const reference of scopeManager?.globalScope.through ?? []) {
    const name = reference.identifier.name;
    if (autoJsGlobals.has(name) || (!reference.isRead() && !reference.isWrite())) continue;
    const parent = parents.get(reference.identifier as unknown as JsNode);
    if (reference.isRead() && parent?.type === "UnaryExpression" && parent.operator === "typeof")
      continue;
    if (reference.isWrite()) {
      diagnostics.push({
        severity: "WARN",
        code: "UNDECLARED_ASSIGNMENT",
        line: reference.identifier.loc?.start.line,
        message: `可能对未声明变量 ${name} 赋值。`,
        fix: "使用 const/let 声明局部变量；AutoJs6/Rhino 全局对象清单并不完整，请检查误报。",
      });
    } else if (reference.isRead()) {
      diagnostics.push({
        severity: "WARN",
        code: "UNDEFINED_IDENTIFIER",
        line: reference.identifier.loc?.start.line,
        message: `读取了未声明标识符 ${name}；它可能是未列入白名单的 Rhino/Java/AutoJs6 全局对象。`,
        fix: "检查拼写或补充已确认的宿主全局白名单；此项不会解析动态注入的 Java/插件符号。",
      });
    }
  }

  // Top-level declarations shadowing AutoJs6 built-in APIs cause runtime errors like "text is not a function".
  for (const variable of scopeManager?.globalScope.variables ?? []) {
    if (!dangerousShadowGlobals.has(variable.name)) continue;
    const def = variable.defs[0];
    const line = def?.name?.loc?.start.line;
    const suggested = `my${variable.name.charAt(0).toUpperCase()}${variable.name.slice(1)}`;
    diagnostics.push({
      severity: "WARN",
      code: "GLOBAL_SHADOW",
      line,
      message: `顶层声明「${variable.name}」与 AutoJs6 内置 API 同名，后续调用 ${variable.name}(...) 将触发「${variable.name} is not a function」。`,
      fix: `建议重命名为不冲突的局部变量名，例如 ${suggested}。`,
    });
  }

  // Plugin checks only apply to unresolved host module roots, not same-named local variables.
  const unresolvedStarts = new Set(
    scopeManager?.globalScope.through.map((ref) => ref.identifier.start) ?? [],
  );

  // AutoJs6 *Matches requires full-string match; plain literals without regex metacharacters often miss.
  for (const node of nodes) {
    if (node.type !== "CallExpression" || !isNode(node.callee)) continue;
    const calleeId = identifier(node.callee);
    if (
      !calleeId ||
      !MATCHES_SELECTOR_NAMES.has(String(calleeId.name)) ||
      !unresolvedStarts.has(calleeId.start)
    ) {
      continue;
    }
    const args = node.arguments;
    if (!Array.isArray(args) || args.length === 0) continue;
    const firstArg = args[0];
    if (
      isNode(firstArg) &&
      firstArg.type === "Literal" &&
      typeof firstArg.value === "string" &&
      firstArg.value.trim().length > 0 &&
      !REGEX_META_RE.test(firstArg.value)
    ) {
      const fnName = String(calleeId.name);
      const matchAlt = fnName.replace(/Matches$/, "Match");
      const containsAlt = fnName.replace(/Matches$/, "Contains");
      diagnostics.push({
        severity: "WARN",
        code: "MATCHES_WHOLE_STRING",
        line: lineOf(node, source),
        message: `${fnName}(${JSON.stringify(firstArg.value)}) 在 AutoJs6 中要求整串精确匹配，纯字面量多一个空格或符号就会匹配失败。`,
        fix: `AutoJs6 6.8.1 建议改用 ${matchAlt}（子串正则）或 ${containsAlt}（包含匹配）。`,
      });
    }
  }
  const pluginUse = new Map<PluginName, JsNode>();
  for (const node of nodes) {
    if (node.type !== "MemberExpression") continue;
    const root = rootIdentifier(node);
    if (!root || !unresolvedStarts.has(root.start)) continue;
    const name = String(root.name);
    if (
      name === "images" &&
      ["findColor", "findMultiColors", "findImage", "matchTemplate", "clip"].includes(
        String(staticPropertyName(node)),
      )
    )
      pluginUse.set("opencv", node);
    if (modulePlugins.has(name as PluginName)) pluginUse.set(name as PluginName, node);
  }
  for (const [plugin, node] of pluginUse) {
    if (plugins[plugin] === "missing") {
      diagnostics.push({
        severity: "ERROR",
        code: "PLUGIN_MISSING",
        line: lineOf(node, source),
        message: `${pluginMessages[plugin]}：目标设备未安装或未启用。`,
        fix: "安装/启用对应插件，或改用已可用的接口。",
      });
    } else if (plugins[plugin] === "unknown") {
      diagnostics.push({
        severity: "WARN",
        code: "PLUGIN_UNKNOWN",
        line: lineOf(node, source),
        message: `${pluginMessages[plugin]}：尚未读取目标设备插件清单。`,
        fix: "连接 MCP Bridge 并读取 device_info.plugins 后再运行。",
      });
    }
  }

  for (const node of nodes) {
    if (!loopLike(node)) continue;
    const isInfinite =
      node.type === "WhileStatement" || node.type === "DoWhileStatement"
        ? isAlwaysTruthy(node.test)
        : node.type === "ForStatement" && (node.test == null || isAlwaysTruthy(node.test));
    const exits = hasGuaranteedLoopExit(node);
    if (isInfinite && !exits) {
      diagnostics.push({
        severity: "WARN",
        code: "LOOP_NEVER_EXITS",
        line: lineOf(node, source),
        message:
          "循环条件恒真或缺少测试条件，且未证明所有控制分支都会离开循环；即使有 sleep 仍可能永久运行。",
        fix: "添加有界循环/退出分支；需要资源释放时将其放在 try/finally 中。",
      });
    }
    if (!isProvablyFiniteLoop(node) && !containsWaitOrYield(node) && !exits) {
      diagnostics.push({
        severity: "WARN",
        code: "LOOP_GUARD",
        line: lineOf(node, source),
        message: "未能证明循环有有限上限、阻塞等待或必经退出路径，可能忙等或长期占用脚本线程。",
        fix: "为 for 循环设置明确上限，或增加 AutoJs6 sleep/await 与可验证的退出条件。",
      });
    }
  }

  for (const node of nodes) {
    const statements = listStatements(node);
    if (!statements) continue;
    let terminated = false;
    for (const statement of statements) {
      if (terminated) {
        diagnostics.push({
          severity: "WARN",
          code: "UNREACHABLE_CODE",
          line: lineOf(statement, source),
          message: "该语句位于必定 return/throw/break/continue 的控制流之后。",
          fix: "删除不可达语句，或调整分支结构。此项不做跨函数/动态控制流证明。",
        });
      }
      if (statementTerminatesList(statement)) terminated = true;
    }
  }

  const imageDeclarations = nodes.filter(
    (node) =>
      (node.type === "VariableDeclarator" && isImageAllocation(node.init) && identifier(node.id)) ||
      (node.type === "AssignmentExpression" &&
        node.operator === "=" &&
        isImageAllocation(node.right) &&
        identifier(node.left)),
  );
  for (const declaration of imageDeclarations) {
    const id = identifier(
      declaration.type === "VariableDeclarator" ? declaration.id : declaration.left,
    )!;
    const name = String(id.name);
    const variable = variables.find(
      (item) =>
        item.defs.some(
          (definition) => definition.type === "Variable" && definition.name?.start === id.start,
        ) || item.references.some((reference) => reference.identifier.start === id.start),
    );
    const referenceStarts = new Set(
      variable?.references.map((reference) => reference.identifier.start) ?? [id.start],
    );
    const overwritten = imageMayBeOverwrittenBeforeCleanup(
      declaration,
      id,
      name,
      variable,
      referenceStarts,
      parents,
    );
    const missingCleanup = !allocatedImageHasCleanup(declaration, name, referenceStarts, parents);
    if (overwritten || missingCleanup) {
      diagnostics.push({
        severity: "WARN",
        code: "IMAGE_LEAK",
        line: lineOf(declaration, source),
        message: overwritten
          ? `图像变量 ${name} 在前一个资源实例被证明释放前又被写入；旧图像可能失去引用。`
          : `图像资源 ${name} 未能证明在正常返回、异常退出及分支路径上都会 recycle()。`,
        fix: `每次分配都单独放入 try/finally，并在 finally 无条件调用 ${name}.recycle()；分析仅覆盖直接变量与显式控制流。`,
      });
    }
  }

  if (!diagnostics.length) {
    diagnostics.push({
      severity: "WARN",
      code: "STATIC_LIMIT",
      message:
        "未发现已实现规则覆盖的问题；已使用 JavaScript AST/作用域与有限控制流规则，但不是 AutoJs6 Rhino 语义、类型或设备运行时验证。",
      fix: "仍需在固定版本的 AutoJs6 实际引擎、插件与目标 Android 设备中运行兼容性测试。",
    });
  }
  return diagnostics;
}
