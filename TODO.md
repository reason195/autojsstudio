# ToDo

状态说明：`[x]` 表示此条所述交付已有代码与验证证据；`[ ]` 表示未完成或部分完成，条目中注明现状与限制。当前交付仍是 Expo 原型，不是原生 Kotlin APK。

## 移动端工作台与 AI 改写

- [x] **移动端工作台壳层、竖屏布局与导航**
  - 主界面按手机竖屏与单手操作设计；底部四项导航可切换生成、积木、诊断、设备面板。
- [x] **固定示例流程与本地预览**
  - 提供固定签到示例、积木树与生成代码；明确本地示例仅供展示，不代表在设备上运行。
- [ ] **用户本地 BYOK 配置与客户端直连 AI Block 改写（代码已写入，尚未验证）**
  - 用户不需要登录 Manus；可以在 AI 设置页配置一个 OpenAI 兼容服务，保存服务商名称、API 地址和模型，并将 API Key 单独保存到 Android/iOS 系统安全存储。网页环境不得把密钥持久化到普通存储。用户手动提交提示后，客户端从本机读取默认配置并直接请求用户选择的服务；提示词、当前积木草稿和 API Key 不经过 AutoJs Studio 后端、Manus LLM、数据库或日志。仓库中的旧 Manus 服务端 AI 改写路由已删除。界面需说明云端服务商将收到提示词和积木草稿，并可能按其规则计费；本地/局域网模型可免去云端服务。输出只允许 Project/Block JSON，仍须经过现有严格 Zod schema 与安全表达式校验；成功才替换草稿，失败保留原项目。AI 不得调用 MCP、执行脚本或设备操作。当前源码的 `pnpm check`、`pnpm lint`、`pnpm test` 均通过（5 个测试文件、61 项通过、1 项跳过）；`pnpm build` 只验证服务端打包。Android APK 尚未通过 Dashboard 生成，真机或在线模型验证尚未完成。
- [x] **AI 输出结构与表达式安全校验**
  - 将模型普通 JSON 文本解析为严格 Zod schema；拒绝 `rawJs`、未知块/字段、不安全表达式、重复 ID、超限项目体积和嵌套深度。所有通过项只交给现有代码生成器；静态诊断不等于 Rhino AST 或真机校验。
- [x] **积木与 JavaScript 双视图**
  - 展示 AI 成功生成的积木和脚本预览。积木/代码编辑、代码反向 AST 解析仍不在本阶段；任何代码预览都不得自动执行。

## MCP Bridge 与设备工具调用

- [x] **Bridge 配置、协议发现与版本兼容**
  - 支持用户输入 MCP Streamable HTTP endpoint 与可选 bearer token。优先 `2026-07-28` stateless 请求：每条 POST 包含协议版本 `_meta`/请求头、`Mcp-Method`，`tools/call` 再包含 `Mcp-Name`；解析 JSON 和 SSE。根据 `UnsupportedProtocolVersionError.supported` 展示可选择的共同现代版本；对非现代 4xx 只提示并允许用户显式切换至 `2025-11-25` initialize/session 流程，不静默回退。提供超时、网络、授权、HTTP 与 JSON-RPC 错误反馈。
- [x] **工具发现与 schema 展示**
  - 连接成功后用户显式请求 `tools/list` 并展示工具名称、描述、JSON Schema 与可编辑参数。连接和发现不能发出 `tools/call`；工具描述、schema、结果均作为非可信内容展示，不交给 AI 执行。
- [x] **每次 MCP 工具调用前的用户确认**
  - 每次调用前都展示当前 Bridge 完整 URL、工具名和完整参数 JSON，等待针对该次调用的单独确认。取消时不得发送请求；只有用户再次确认后才能发起 `tools/call`。按 schema 的 `x-mcp-header` 注释镜像参数到 HTTP headers，并对非安全 ASCII 值采用 MCP Base64 sentinel 编码。
- [x] **设备写操作与脚本运行确认**
  - 对写操作/执行型工具，在确认页明确写明副作用。选中 `script_run_file` 或其他脚本执行工具时额外展示目标路径及完整脚本文本；路径或脚本正文缺失/不完整时禁止发送。执行只能通过该次独立确认发生，AI、代码预览、诊断、Bridge 连接或工具发现均不得触发执行。执行结果只能按 Bridge 返回展示，未经真机验证不能宣称真实运行成功。
- [x] **插件状态来源**
  - `ocr`、`opencv`、`barcode`、`yolo`、`flow`、`mail`、`docs` 未连接或读取前显示未知。只有用户确认调用设备信息工具并收到可解析响应后才更新，不能伪装真机状态。当前仅接受白名单插件名和明确 boolean/status 字段；无法解析时仍显示未知。
- [ ] **原生桥接与真实设备验证（未实现）**
  - 本原型只向用户配置的 MCP endpoint 发出经确认的 HTTP 请求；不包含 MCP Bridge server、Android SAF、Intent、悬浮服务、屏幕拾取、AutoJs6 安装/运行时或原生 OCR/YOLO。AndroidManifest 服务片段目前仅记录在 `docs/native-blueprint.md`，不是当前 Expo 应用已声明或已验证的原生配置；只有在选择原生部署方案并实现服务类/资源后才应加入。`tests/mcp-client.test.ts` 的阶段一 AutoJs6 Bridge 契约用例只使用 mock，不代表已连接真 Bridge。仍需提供实际 endpoint 与目标设备/AutoJs6 build，在逐次确认后验证真实返回；未经确认不得连接或发出设备操作。

## 项目结构与原生实现蓝图

- [x] **固定模板与交付边界说明**
  - 当前工程因 WebDev Mobile 固定模板为 Expo/React Native/TypeScript，交付不是可编译 Kotlin APK。
- [x] **原生项目目录与依赖候选蓝图**
  - 给出后续 Android/KMP 项目目录结构、版本目录候选及核心包划分，并注明这不是实际 Gradle 工程。
- [x] **版本目标及原生桥接边界说明**
  - 记录 AutoJs6 v6.8.0/v6.8.1、Rhino 2.0.0+、MCP Bridge、SAF、Intent 与悬浮窗接入边界。

## 核心数据模型与 AutoJs6 代码生成

- [x] **Project / Block 数据模型**
  - 定义 `Project`（含 root 主流程与 modules 子模块函数）与 `Block` 树；嵌套槽位支持 `body` / `else` / `catch`，包含常用参数与手动 `rawJs`。
- [x] **基础 AutoJs6 代码生成器**
  - 覆盖无障碍、延时、WakeLock、返回/桌面、控件选择/点击、滑动、OCR、找色/多色、条码、YOLO、分支/循环、异常、Flow、邮件与 rawJs 模板；插件模板和可选 API 仍需真机验证。
- [ ] **完整 6.8+ 语义和 Rhino API 兼容验证（部分完成）**
  - 继续检查 `const`/`let`、`async/await`、Promise 微任务、模块调用、无障碍点击回退、OCR/图像/插件 API 与安全模板；不得用旧版 Auto.js 4.1 语法。兼容计划中的代码样例已按语法特性隔离；MCP Bridge 用例当前是 mock 协议契约测试，尚无目标 AutoJs6 APK/JAR、真机逐项编译运行或插件集成证据。

## 静态诊断与结果呈现

- [x] **轻量 ERROR/WARN 诊断器**
  - 已覆盖部分 `const` 再赋值、插件未知/缺失、循环风险和图像资源回收风险；实现明确说明它不是 Rhino AST 或运行时验证。
- [x] **有边界的 AST/作用域与控制流诊断**
  - 已升级为 Acorn AST + eslint-scope：覆盖 lexical scope/闭包/参数、const 非初始化写入、未定义读取/裸写线索、插件根标识符、安全整数边界的简单有界 for、while/do-while/for 恒真或无条件循环出口、continue/break 路径、基本不可达语句，以及直接 captureScreen/clip 变量在 return/throw/分支/try-finally 与 recycle 前重赋值时的生命周期线索；测试含闭包、作用域遮蔽、嵌套循环 break、continue、异常/提前 return、分支泄漏和旧图像被覆盖案例。规则仍是有边界的语法/控制流分析，不等于完整 ECMAScript 类型/控制流语义或 Rhino 诊断；动态 eval/with、Java/AutoJs6 全局白名单、别名/跨函数所有权及任意宿主调用异常仍可能误报/漏报。Rhino 6.8.1 实际引擎与设备集成验证另列于下项，未完成。

- [x] **AutoJs6 6.8+ / Rhino 兼容测试计划与外部依据**
  - `docs/rhino-compatibility-test-plan.md` 记录官方 Rhino fork/JAR、AutoJs6 6.8.1 最终版本边界、语言/宿主/设备分层测试矩阵、项目当前 Expo Android 配置及构建差距；实际目标设备、JAR 和插件的运行时结果仍待授权环境验证。

## 自动化构建与测试

- [x] **GitHub Actions CI（首次云端运行通过）**
  - `.github/workflows/ci.yml` 在推送 `main`、面向 `main` 的 Pull Request 和手动触发时使用 Node.js 22、pnpm 9.12.0 与冻结锁文件安装依赖，运行类型检查、lint、Vitest、Express/tRPC 服务端构建和 Expo Web 静态导出；首次 GitHub Actions 运行 `47904073829` 全部通过。流程只读仓库内容，不使用 secrets，也不生成 Android/iOS 原生安装包。

## Android 发布包与签名

- [x] **Google Play AAB 上传签名基础设施**
  - Expo 配置从 `ANDROID_VERSION_CODE` 读取正整数并写入 Android `versionCode`；本地 config plugin 已通过 Expo Android prebuild 验证，可在签名构建时将 upload-key 配置注入 Gradle。GitHub Actions 工作流手动运行、仅限 `main`，`android-production` 环境也仅允许 `main` 并已配置四个 upload-key secrets。新应用使用 RSA-2048 JKS 上传密钥，alias 为 `autojsstudio-upload`；私钥和凭证备份在仓库之外。`pnpm check`、`pnpm lint`、`pnpm test` 均通过（5 个测试文件通过、1 个跳过；61 项通过、1 项跳过）。
- [ ] **新应用 Play Console 上传证书登记与签名 AAB 工件**
  - 仍须在 Play Console 创建应用并登记公开 PEM 上传证书；之后才能向 Play 上传 AAB。AAB 工作流工件尚未生成、尚未上传或发布。
- [ ] **个人用途 Android APK**
  - 仍须在 Expo Dashboard 选择 Android APK (Personal Use) 并启动构建；Sandbox 中的 `pnpm build` 不是 APK。完成后从 Dashboard 下载 APK。

## MCP 规范参考

- [x] **官方协议实现依据已记录**
  - `docs/mcp-protocol-notes.md` 记录 Streamable HTTP、Tools、版本协商和逐次用户确认来源。


## 下一开发版本 vNext（拟议；正式版本号待定）

详细目标、实施阶段、依赖与验收门见 [`plan.md` 的“下一开发版本规划”](plan.md#下一开发版本规划vnext提案)。本节只新增尚未进入既有清单的功能待办；既有 BYOK、原生桥接/真机、Rhino、个人 APK 与 Play AAB 未完成项继续以本文件上文的原条目为准，不在此重复，也不得提前勾选。

### P1：本机项目库与流程编辑

- [x] **本机项目库与 Project 持久化**
  - 已实现 `lib/studio/project-store.ts`、`lib/studio/project-storage.ts` 与 `components/studio/ProjectLibraryModal.tsx`：支持空白/示例新建、打开/切换、重命名、复制和删除（删除前确认）；不同项目草稿互相隔离，冷启动通过 AsyncStorage 恢复项目列表与当前项目。包含 `schemaVersion: 1`、Zod 校验与旧版迁移策略；数据损坏或高版本时明确提示恢复备份或手动重置，不静默覆盖原数据。不存储 API Key 或 MCP bearer token，不依赖服务端或 Manus 登录；已通过 `tests/studio-vnext.test.ts` 单测（真机 APK 冷启动仍待设备验收）。
- [x] **类型化 Block 编辑器 MVP**
  - 已实现 `lib/studio/block-editor.ts` 与 `components/studio/BlockEditorSection.tsx`：对 `waitForAccessibility`、`sleep`、`back`、`home`、`intent`、`clickSelector`、`swipe` 提供新增、删除、复制、上下排序及类型化参数编辑；支持 `if/else`、`forOf`、`whileGuard`、`tryCatch` 的嵌套槽位编辑。所有编辑实时刷新 `generateCode` 与静态诊断；`ocr`、视觉、插件与 `rawJs` 积木以只读形式完整保留，不静默丢弃；`aiProjectSchema` 仍拒绝 `rawJs`。已通过 `tests/studio-vnext.test.ts` 单测。
- [x] **工作台真实状态与边界文案**
  - 已更新 `app/(tabs)/index.tsx`：移除“主流程 · 5 块”“checkin.js”“双向视图已就绪”“可运行的脚本”等静态或误导文案，改为按当前 Project 动态计算块数、文件名与预览/未验证状态。
- [x] **生成脚本复制/分享**
  - 已实现 `lib/studio/export-script.ts` 与 `components/studio/ScriptExportModal.tsx`：导出与当前预览一致的 JavaScript，标注项目名与“未经目标 Rhino 引擎或真机设备验证”，支持复制与系统 `Share.share` 分享；失败或取消不更改草稿，也不触发 MCP、设备写入或脚本执行。已通过 `tests/studio-vnext.test.ts` 单测。

### P2：可靠性与真实设备验证（承接上方既有未完成门槛）

- [x] **AI 改写候选审阅与撤销**
  - 已实现 `lib/studio/ai-rewrite-state.ts` 与 `components/studio/AiReviewModal.tsx`：AI 改写通过 Zod 安全校验后先进入前后对比审阅弹窗，由用户确认接受或放弃，接受后在当前项目提供一步撤销（`撤销上次改写`）；失败、拒绝或取消均保留原项目。仍禁止 AI 调用 MCP 或执行脚本；已通过 `tests/studio-vnext.test.ts` 单测。
- [ ] **授权 Android 设备上的 MCP Bridge Beta 验收（当前阻塞：缺少授权测试设备与真实 Bridge endpoint）**
  - 在现有“原生桥接与真实设备验证”未完成项基础上，取得真实兼容 endpoint、AutoJs6 build 与授权测试设备；依次验证发现工具/只读状态、低风险可逆写操作、隔离路径脚本执行。逐次展示完整 endpoint/工具/参数；执行时展示目标路径和完整脚本文本；取消不得发请求，缺失路径或脚本不得调用，并记录真实协议/设备结果。无 endpoint 或设备时标为阻塞；mock 测试不得标记为真实设备通过。
- [x] **MCP 不安全传输提示**
  - 已在 `lib/mcp/client.ts`（`getTransportSecurityInfo`）与 `components/studio/McpBridgePanel.tsx` 实现：HTTPS 为首选；使用 `http://` endpoint（尤其配置 Bearer token 时）会提示明文传输风险，并在确认弹窗中要求显式勾选确认当前连接后才允许发送请求；变更地址或 token 会重置确认状态。已通过 `tests/mcp-client.test.ts` 单测。

### P3：有条件的发布门

- [ ] **Play 内部测试轨道验收（仅在决定进行 Play 测试发布时）**
  - 先完成既有 Play Console 上传证书登记与手动签名 AAB 待办，再用高于已上传版本的 `versionCode` 构建并下载 AAB，手动上传到内部测试轨道并验证安装/更新。工作流不自动上传、不自动发布；发布证据与个人用途 APK、CI 测试 APK 分开记录。
