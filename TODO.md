# ToDo

状态说明：`[x]` 表示此条所述交付已完成；`[ ]` 表示未完成或部分完成，条目中注明现状与限制。当前产品是可预览 Expo 原型，不是原生 Kotlin APK。

## 移动端工作台与连接状态

- [x] **移动端工作台壳层、竖屏布局与导航**
  - 主界面按手机竖屏与单手操作设计；底部四项导航可切换生成、积木、诊断、设备面板，主要操作会给出可见反馈。
- [x] **固定示例流程与输入区**
  - 提供自然语言需求输入区、可查看的本地固定签到示例、对应积木与生成代码；明确输入文本不会改写该示例，当前没有调用在线模型。
- [ ] **自然语言脚本生成与增量对话改写（未实现）**
  - 提供手机端自然语言脚本生成交互，可输入自动化需求并查看演示生成结果；支持增量改写意图的对话式交互。现有输入仅是草稿控件，需接入真实模型/提示构造与会话状态后才满足此项。
- [ ] **可编辑的 Block DSL 与 JavaScript 双视图（部分完成）**
  - 提供 Block DSL 与 JavaScript 代码双视图编辑器，展示可视流程与对应脚本。当前仅有固定示例的只读积木/代码预览，没有积木编辑、代码编辑或代码反向解析；界面已标明该限制。
- [ ] **设备连接及插件状态展示（部分完成）**
  - 提供设备连接及插件状态栏，显示 `ocr`、`opencv`、`barcode`、`yolo`、`docs` 等可用/不可用/模拟状态；未连接时必须明确标出，不伪装真机状态。当前显示设备未连接、插件状态未知；真实设备读取及各状态映射待 MCP 接入。
- [x] **屏幕拾取器入口与未接入提示**
  - 提供屏幕拾取器入口；浏览器原型明确说明 Android 悬浮窗、控件树/ROI 拾取还未接入。当前仅为界面入口和说明，不执行拾取。

## 项目结构与原生实现蓝图

- [x] **固定模板与交付边界说明**
  - 说明目标技术栈为 Kotlin + Jetpack Compose（Material 3）、MVVM/MVI、Room/DataStore + Kotlinx Serialization；当前项目因 WebDev Mobile 固定模板为 Expo/React Native/TypeScript，交付的可运行产物不是可编译 Kotlin APK。
- [x] **原生项目目录与依赖候选蓝图**
  - 给出后续 Android/KMP 项目目录结构、`libs.versions.toml` 依赖建议及核心包划分，明确标注是原生工程蓝图/配置示例，而非当前工程实际 Gradle 配置。版本候选需在新原生工程按对应 Kotlin/Compose/AGP 矩阵复核。
- [x] **版本目标及原生桥接边界说明**
  - 列明目标 AutoJs6 v6.8.0/v6.8.1 与 Rhino 2.0.0+ 范围，以及 MCP Bridge、SAF、Intent、悬浮窗的未连接状态。蓝图列出本机/局域网 Bridge 与 HTTP/SSE 或 WebSocket 传输候选，并将用户授权的 `/sdcard/脚本/` 作为工作区建议；这些均不是当前原型已接入的能力。

## 核心数据模型与 AutoJs6 代码生成

- [x] **Project / Block 数据模型**
  - 定义 `Project`（含 root 主流程与 modules 子模块函数）与 `Block` 树；嵌套槽位支持 `body` / `else` / `catch`，包含常用参数与 `rawJs`。
- [x] **当前代码生成器覆盖的基础积木子集**
  - 已为无障碍等待、延时、WakeLock、返回/桌面、控件选择与点击/坐标回退、滑动、OCR、找色/多色、条码、YOLO、if/else、for-of、有限循环、try/catch、Flow、邮件和 rawJs 提供生成分支；`Project.modules` 会输出函数定义。OCR/图像示例包含资源回收表达式；Flow 默认链式方法使用文档示例中的 `click()`。
- [ ] **完整的 6.8+ 语义覆盖与 API 兼容性验证（部分完成）**
  - 生成符合 AutoJs6 6.8+ 的 JavaScript，支持 `const`/`let`、`for (const x of list)`、`async/await`、Promise 微任务回调及箭头函数约束。
  - 严禁生成对 `const` 变量二次赋值；不得生成已废弃或旧版 Auto.js 4.1 语法。兼容示例中列出的 `ocr.mlkit` / `ocr.paddle` / `ocr.rapid`、`images.findColor`、`images.findMultiColors`、`barcode.detectAll`、`flow`、`mail.send` API 命名。
  - 对常用流程块生成可靠代码：`auto.waitFor()`、WakeLock、`sleep`、`back()`、`home()`、Intent、无障碍点击（`node.click()` 优先、必要时 `bounds().centerX/Y()`）、滑动、OCR/找图/找色/条码/YOLO、if/else、for-of、whileGuard、try/catch、Flow 及 rawJs。
  - 最佳实践模板优先使用无障碍 id/text/desc、局部或缓存 OCR、动态 bounds 中心点三层容错；脚本模板包含安全区检查、有限延时、安全验证暂停人工介入和图像资源回收的表达方式。
  - 现状：部分 API 是未连接插件的代码模板；没有在 Rhino/AutoJs6 真机上逐项编译运行验证，`async/await` 与 Promise 微任务约束、模块调用、完整安全模板及全部可选 API 兼容性仍待补齐和验证。

## 静态诊断与结果呈现

- [x] **轻量 ERROR/WARN 诊断器与界面**
  - 脚本生成或运行前扫描并分级输出 `ERROR` / `WARN`；已覆盖 `const` 再赋值、部分插件缺失/未知、缺少等待/退出提示的 `while` 模式，以及图像捕获与回收的启发式检查。诊断界面提供原因与可执行修复提示；实现明确说明这不是 Rhino AST 或运行时验证。
- [ ] **完整的启发式诊断范围与定位（部分完成）**
  - 根据 `DevicePlugins` 状态识别 `ocr.`、`images.findImage`、`barcode.` 等依赖；插件缺失时告警/拦截运行建议。
  - 检查 `const` 二次赋值、简单未定义变量线索、没有退出条件或缺少 `sleep` 的 `while` 死循环风险。
  - 检查 `images.captureScreen()` / `images.clip()` 与 `.recycle()` 的配对；说明静态启发式检查不等于 Rhino 完整 AST/运行时检查。
  - 给出诊断行号、简明原因和可执行修复建议。
  - 现状：插件、循环、符号和图像资源检查均为简化正则/窗口启发式；未声明变量只检查有限形式，图像释放不做控制流配对，部分诊断没有行号，尚未达到完整覆盖。

## Android/MCP 接入边界透明说明

- [x] **未连接能力如实说明**
  - 说明目标设备通信双模式：本机/局域网 MCP Bridge（HTTP/SSE 或 WebSocket）及本地工作区 SAF/`/sdcard/脚本/`、Intent/AutoJs6 外部调用。当前原型明确未连接真实 MCP 服务、Android SAF、原生 OCR/YOLO、屏幕拾取或设备脚本执行。
- [x] **计划中的 MCP 工具与 Docs 资源清单**
  - 列出计划支持的 MCP 工具：`device_info`、`device_ensure_accessibility`、`ui_explain_selector`、`yolo_detect`、`opencv_find_image`、`opencv_find_color`、`script_catalog`、`script_run_file`、`files_list`，以及 Offline Docs 的 `autojs6://docs/{+path}` 资源读取。
- [ ] **原生桥接、授权和真实设备执行（未实现）**
  - 接入 MCP、SAF、Intent、悬浮服务、OCR/YOLO 插件、AutoJs6 设备及脚本运行；完成后方可宣称真实连接、拾取或执行。当前 Expo 原型不调用这些能力。
