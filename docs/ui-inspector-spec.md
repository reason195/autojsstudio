# UI Inspector 接口规范（控件树读取 · 选择器合成 · 代码插入）

> 作者：@scout（只读调研）｜实现：@device-reader（lib/mcp/ui-tree.ts）、@inspector-ui（selector-codegen + UiInspectorPanel）
> 参考：autojs6-studio `legacy-web/控件拾取器实现方案.md`、`shared/.../picker/PickerLogic.kt`、`NodeSelectorEngine.kt`、`model/LayoutNode.kt`

## 0. 调研结论

### B（autojs6-studio）怎么读控件树
- **不用 uiautomator**。全部走 AutoJs6 MCP Server（设备端无障碍服务）的工具：
  | 工具 | 用途 |
  | --- | --- |
  | `ui_dump` | `format=json\|text\|xml`，`maxDepth≤32`，`maxNodes≤400`，`visibleOnly`；json 为先序扁平数组（也兼容递归 `children`） |
  | `ui_find` | 按 selector 查节点，返回 `count`、`bounds`、`center`；用于唯一性校验 |
  | `ui_explain_selector` | 解释 selector 为何不命中 |
  | `screen_capture` | 截图（30 次/分钟限流；不要用 `annotate`，自己画框） |
  | `ui_click` | `nodeRef` / `selector` / `x,y` |
- json 节点字段：`depth,index,childCount,visible,className,text,desc,id,bounds{left,top,right,bottom},center[x,y],clickable,enabled,longClickable,scrollable,checkable,checked,editable,focused,selected`。别名兼容：`contentDescription/description → desc`，`resourceId → id`。
- 父子关系由 `depth` 先序栈重建（`linkParentsByDepth`）；`ui_find` 扁平结果用 bounds 包含关系重建（`buildHierarchy`）。
- 选择器：id > text(+className) > desc > textContains/descContains > className+depth/index（不推荐）> bounds 中心坐标；不可点击节点用 `compass("pN")` 上溯最近可点击祖先；用 `ui_find` 的 `count===1` 判唯一；给 0–100 稳定性分。
- 代码样式：`text("x").findOne(3000).click();`；带 compass 时 `wait(locate, …)`；另有 `pickup({...}, w => w.click())`。

### A（autojsstudio）现状
- `McpClient.callTool(tool, args, mode, protocolVersion)`（lib/mcp/client.ts）；会话 `McpSession {client, tools, mode, protocolVersion, endpoint}`（lib/mcp/session.ts）。
- 已有：`findRunnableScriptTool(tools)`、`buildScriptRunArguments(...)`、`isScriptExecutionTool`、`parseToolResultText(result)`（device-info.ts）。
- 积木：`Block {id,type,params}`；相关类型 `clickSelector{text|desc|id,timeout}`、`waitForElement`、`inputText{text,timeout}`、`clickPoint{x,y}`、`swipe{x1,y1,x2,y2,duration}`、`rawJs`；codegen `selectorOf` 优先级 id > desc > text。插入用 `addBlockAtPath(project, path, type, index)` + `updateBlockParamsAtPath`。

### 读取策略（A 中实施，按顺序降级）
1. **`ui_dump`(format=json)** — 会话工具列表里有就用（首选，设备无障碍）。
2. **脚本兜底**：通过 `findRunnableScriptTool` 下发一段 AutoJs6 脚本，遍历 `auto.root`（或 `auto.windowRoots`）并 `JSON.stringify` 打印/返回，再用 `parseToolResultText` 取回（见 §2.3）。
3. **不使用 uiautomator dump**（魅族 Flyme 会杀进程）；最多作为显式开关的最后兜底，默认关闭。
- 截图：有 `screen_capture` 就取；没有则只显示树列表，叠层禁用。

## 1. 类型（lib/mcp/ui-tree.ts 导出）

```ts
export type UiBounds = { left: number; top: number; right: number; bottom: number };

export type UiNode = {
  key: string;              // 稳定键：`${index}` 先序下标字符串
  index: number;            // 扁平数组下标（先序）
  parentIndex: number;      // -1 = 根
  depth: number;
  indexInParent: number;    // 来自 ui_dump `index`；未知 -1
  childCount: number;
  className: string;
  packageName?: string;
  text: string;             // 原样保留（不 trim）
  desc: string;
  id: string;               // 完整资源 id，如 com.x:id/btn
  bounds: UiBounds;         // 设备像素
  center: [number, number];
  clickable: boolean;
  longClickable: boolean;
  editable: boolean;
  scrollable: boolean;
  checkable: boolean;
  checked: boolean;
  enabled: boolean;
  visible: boolean;
  focused: boolean;
  selected: boolean;
  ref?: string;             // text 格式的 #n 引用（可选）
};

export type UiTreeSource = "ui_dump" | "script" | "uiautomator";

export type UiSnapshot = {
  nodes: UiNode[];          // 先序扁平
  window?: { packageName?: string; activity?: string; bounds?: UiBounds };
  screen: { width: number; height: number };   // 设备像素，用于截图换算
  screenshot?: { uri: string; width: number; height: number }; // data:image/... base64
  source: UiTreeSource;
  truncated: boolean;
  capturedAt: number;       // Date.now()
  signature: string;        // 窗口签名：package+activity+节点数+前若干 className 哈希，用于过期判断
};

export class UiTreeError extends Error {
  code: "NO_TOOL" | "ACCESSIBILITY_OFF" | "PARSE" | "TIMEOUT" | "RATE_LIMIT" | "UNKNOWN";
}
```

## 2. 读取函数（lib/mcp/ui-tree.ts）

```ts
export type ReadUiTreeOptions = {
  maxDepth?: number;        // 默认 32
  maxNodes?: number;        // 默认 400
  visibleOnly?: boolean;    // 默认 true
  withScreenshot?: boolean; // 默认 true
  allowUiautomator?: boolean; // 默认 false
  signal?: AbortSignal;
};

export function canReadUiTree(tools: McpTool[]): { dump: boolean; script: boolean; screenshot: boolean };
export async function readUiTree(session: McpSession, opts?: ReadUiTreeOptions): Promise<UiSnapshot>;
export async function captureScreen(session: McpSession): Promise<UiSnapshot["screenshot"] | undefined>;
export async function countSelectorMatches(session: McpSession, selector: SelectorSpec): Promise<number | null>; // ui_find，无工具返回 null

// 纯函数（单测）
export function normalizeUiNode(raw: unknown, index: number): UiNode;
export function parseUiDumpResult(result: unknown): Omit<UiSnapshot, "screenshot" | "source" | "capturedAt">; // 兼容扁平 nodes / 递归 children / content[].text 内嵌 JSON
export function linkParentsByDepth(nodes: UiNode[]): UiNode[];
export function buildUiTreeScript(opts: ReadUiTreeOptions): string;
export function findNodeAtPoint(nodes: UiNode[], x: number, y: number): UiNode | undefined; // 包含该点的最小面积 visible 节点
export function getAncestors(nodes: UiNode[], node: UiNode): UiNode[];
```
- 工具查找：`tools.find(t => /^ui_dump$/i.test(t.name))`，`screen_capture`、`ui_find` 同理；脚本工具用现有 `findRunnableScriptTool` + `buildScriptRunArguments`。
- 结果解包：优先 `structuredContent`，否则 `content[].text` 取 JSON；图片取 `content[].type==="image"` 的 `data`+`mimeType`。

### 2.3 兜底脚本（buildUiTreeScript 生成，Rhino 兼容 ES5 风格）
```js
auto.waitFor();
var out = [], MAX = 400, MAXD = 32;
function walk(n, d, idx) {
  if (!n || out.length >= MAX || d > MAXD) return;
  var b = n.bounds();
  out.push({ depth: d, index: idx, childCount: n.childCount(), className: String(n.className() || ""),
    text: String(n.text() || ""), desc: String(n.desc() || ""), id: String(n.id() || ""),
    packageName: String(n.packageName() || ""),
    bounds: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
    clickable: n.clickable(), longClickable: n.longClickable(), editable: n.editable(),
    scrollable: n.scrollable(), checkable: n.checkable(), checked: n.checked(),
    enabled: n.enabled(), visible: n.visibleToUser(), focused: n.focused(), selected: n.selected() });
  for (var i = 0; i < n.childCount(); i++) walk(n.child(i), d + 1, i);
}
walk(auto.root, 0, 0);
var payload = JSON.stringify({ screen: { width: device.width, height: device.height },
  window: { packageName: currentPackage(), activity: currentActivity() }, truncated: out.length >= MAX, nodes: out });
console.log("__UITREE__" + payload + "__END__");
```
解析时在返回文本中截取 `__UITREE__ … __END__` 之间的 JSON（日志可能混入其他行）。

## 3. 选择器与代码生成（lib/autojs/selector-codegen.ts）

```ts
export type SelectorCond = { key: "id"|"idMatches"|"text"|"textContains"|"desc"|"descContains"|"className"|"depth"|"indexInParent"; value: string | number };
export type SelectorSpec = SelectorCond[];      // 链式条件

export type SelectorCandidate = {
  spec: SelectorSpec;
  expr: string;            // 如 text("更多任务").className("android.widget.TextView")
  label: string;           // UI 显示
  strategy: "id" | "text" | "desc" | "contains" | "structure" | "bounds";
  compass?: string;        // 如 "p2"：自身不可点，上溯可点祖先
  localCount: number;      // 在快照内的命中数（纯本地）
  deviceCount?: number;    // ui_find 校验结果
  score: number;           // 0–100
  warnings: string[];
};

export type InspectorAction = "click" | "longClick" | "setText" | "scrollForward" | "scrollBackward" | "waitFor" | "exists" | "clickPoint" | "swipe";

export function proposeSelectors(target: UiNode, all: UiNode[]): SelectorCandidate[]; // 按 score 降序
export function matchLocal(spec: SelectorSpec, all: UiNode[]): UiNode[];
export function selectorToExpr(spec: SelectorSpec): string;
export function selectorToMcpJson(spec: SelectorSpec): Record<string, string | number>; // 给 ui_find
export function clickableCompass(target: UiNode, all: UiNode[], maxSteps?: number): string; // "" | "pN"
export function availableActions(node: UiNode): InspectorAction[];
export function generateActionCode(c: SelectorCandidate, action: InspectorAction, opts?: { text?: string; timeout?: number; node?: UiNode }): string;
export function toBlock(c: SelectorCandidate, action: InspectorAction, opts?: { text?: string; timeout?: number; node?: UiNode }): { type: BlockType; params: Block["params"] };
```

### 3.1 候选顺序与评分（起始 100）
| 序 | 策略 | 条件 | 扣分 |
|---|---|---|---|
| 1 | id | `id` | 0（id 含混淆/hash 时 -15） |
| 2 | id | `idMatches(".*/name$")`（去包名） | -8 |
| 3 | text | `text`+`className` | -13 |
| 4 | text | `text` | -10 |
| 5 | desc | `desc` | -6 |
| 6 | contains | `textContains`/`descContains`（取首行稳定片段 ≤24 字） | -16 |
| 7 | structure | `className`+`depth`+`indexInParent` | -45 |
| 8 | bounds | 中心坐标 `click(x, y)` | -60 |
- 规则：text/desc 为纯数字计数、价格、时间等易变内容 -15；`localCount>1` 每加一约束 -5，仍不唯一 -20 并警告；自身不可点且使用 compass -5；`score<60` 黄色提示。
- 唯一性：先 `matchLocal`，再（若有 `ui_find`）`countSelectorMatches` 写入 `deviceCount`，以设备结果为准。
- 字符串转义一律 `JSON.stringify`；正则值先 escapeRegex。

### 3.2 生成代码
```js
// click / longClick
id("com.x:id/btn").findOne(3000).click();
id("com.x:id/btn").findOne(3000).longClick();
// setText
id("com.x:id/input").findOne(3000).setText("hello");
// scroll
className("androidx.recyclerview.widget.RecyclerView").findOne(3000).scrollForward();
// waitFor / exists
id("com.x:id/btn").waitFor();
if (text("签到").exists()) { /* ... */ }
// compass（自身不可点）
var w = text("更多任务").findOne(3000); w && w.compass("p2").click();
// 坐标兜底
click(540, 1164);
```
`findOne(timeout)` 可能返回 null：生成时统一 `var w = SEL.findOne(t); if (w) w.ACTION();`（单行展开为两行）。

### 3.3 映射到积木（toBlock）
| 动作 | 积木 | params |
|---|---|---|
| click，候选仅 id/text/desc 单条件且无 compass | `clickSelector` | `{id|text|desc, timeout}` |
| waitFor（同上条件） | `waitForElement` | `{id|text|desc, timeout}` |
| setText（同上） | `inputText` | 需确认现有 inputText 参数是否支持选择器；否则用 rawJs |
| clickPoint / bounds 策略 | `clickPoint` | `{x, y}` |
| swipe | `swipe` | `{x1,y1,x2,y2,duration:450}` |
| 其余（链式、compass、longClick、scroll、exists） | `rawJs` | `{code}`（字段名以 codegen `rawJs` 分支为准） |

## 4. 组件（components/studio/UiInspectorPanel.tsx）

```ts
export type UiInspectorPanelProps = {
  visible: boolean;
  session: McpSession | null;               // 由 McpBridgePanel onSessionChanged 提供
  onInsertBlock: (block: { type: BlockType; params: Block["params"] }) => void; // 插到当前选中路径末尾（addBlockAtPath + updateBlockParamsAtPath）
  onInsertCode?: (code: string) => void;    // 代码视图模式下直接插入文本
  onNotice?: (msg: string, tone: "ok" | "warn" | "error") => void;
};
```
交互流程：
1. **刷新**：按钮调用 `readUiTree(session)`；session 为空/无工具 → 置灰并说明原因（`canReadUiTree`）。显示来源徽标（ui_dump / script）和 `truncated` 提示。
2. **截图叠层**：截图按容器宽度等比缩放，`scale = displayWidth / snapshot.screen.width`；所有 `visible` 节点画细框，选中节点高亮填充；点击图片 → 反算设备坐标 → `findNodeAtPoint`；无节点则提供「以坐标插入 clickPoint」。
3. **树列表**：按 depth 缩进、默认展开 3 层，可折叠；行显示 `shortClass  text/desc/id名`；过滤：搜索框、「只看可点击」「只看有文本」。树与截图选中联动；提供「选父节点 ↑」。
4. **详情**：id / text / desc / className / bounds / center / 标志位；候选选择器列表（expr、score、唯一性徽标 local/device、warnings），默认选第一项。
5. **动作**：`availableActions(node)`（editable → setText 需输入框；scrollable → scroll；longClickable → longClick）。下方实时预览 `generateActionCode`。
6. **插入**：「插入为积木」→ `onInsertBlock(toBlock(...))`；「插入代码」→ `onInsertCode`。插入前比对 `signature`/`capturedAt` 超过 60s 提示「界面可能已变化，建议刷新」。
7. 大列表用 `FlatList`（扁平 + 折叠集）；截图 `Image` + 绝对定位 `View` 框（RN 不用 SVG 依赖）。

## 5. 分工与验收
- @device-reader：`lib/mcp/ui-tree.ts` + 单测（解析扁平/递归/内嵌文本、depth 建树、脚本输出截取、findNodeAtPoint）。
- @inspector-ui：`lib/autojs/selector-codegen.ts` + 单测（优先级、唯一性降级、转义、compass、toBlock）与 `UiInspectorPanel.tsx`，并在 Studio 页面接入（session 来自 McpBridgePanel 的 onSessionChanged）。
- 不修改 McpClient 协议层；不引入 uiautomator 默认路径。
