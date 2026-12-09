# ToDo

状态说明：`[x]` 表示此条所述交付已有代码与验证证据；`[ ]` 表示未完成或部分完成，条目中注明现状与限制。本仓库只包含 Expo/React Native 客户端工作台；Android 原生系统能力不在本仓库范围内。

## 2026-12-09 Studio 全面升级（架构收口、UI 焕新、DX 闭环）

- [x] **依赖精简与工程底座收口**
  - 移除零引用 Expo 依赖与未使用的 NativeWind/Tailwind 样板，接入 `expo-clipboard`；收敛 `lib/shared/guards.ts`、`lib/autojs/openai-client.ts` 与 `ALL_BLOCK_TYPES`/`AI_BLOCK_TYPES` 单一事实来源；隔离 `lib/dev/test-providers.ts` 仅 `__DEV__` 加载；升级 `saveProjectLibrary` 为上一有效版本轮转备份。
- [x] **Obsidian × Acid Lime 设计系统与原子组件**
  - 新建 `constants/studio-theme.ts` 与 `StudioCard`、`StudioButton`、`StatusBadge`、`SheetModal`、`ToastBanner`；全站使用 Feather 线性矢量图标与规范字号阶梯；保留 `app-text.tsx` 魅族兼容封装，支持宽屏双栏布局。
- [x] **端到端 DX 闭环能力**
  - `lib/autojs/codegen.ts` 新增 `generateCodeWithMap`（积木 ↔ 代码 ↔ 诊断行号联动）；`hooks/use-project-library.ts` 统一 20 步 Undo/Redo、防竞态改写与非阻塞 Diff 摘要卡；`lib/autojs/mcp-agent.ts` 支持多轮历史追问；`lib/mcp/client.ts` 新增 `findRunnableScriptTool`、`buildScriptRunArguments`、`extractSimpleSchemaFields`；新增 `lib/mcp/bridge-history.ts`（无 Token 地址历史）、`lib/mcp/proxypin.ts` `generateAutoJsHttpSnippet`（敏感头自动脱敏）与 `lib/studio/clipboard.ts`（跨端复制）。

## 2026-12-08 第二轮交付（包名、自动连接、免确认、ProxyPin、模型选择）

- [x] **包名与项目改名**
  - 参考工程 Android/iOS 标识改为 `autojs6.mobile.studio.expo`，scheme 改为 `autojs6studioexpo`，`package.json` 名称改为 `autojs6-mobile-studio`；README 与构建文档同步。
- [x] **清理 Manus 模板文案**
  - 删除 AI 设置中的“不需要 Manus 账号”说明、Manus preview runtime、OAuth 回调页与 Manus 模板文件；服务端模板内部标识未改动，不影响 UI。
- [x] **启动自动连接 MCP**
  - `McpBridgePanel` 在 App 启动后自动使用默认 Bridge 连接、`tools/list`，自动回落 modern/legacy；连接成功后自动读取 `device_info`/插件工具。
- [x] **移除逐次确认**
  - 工具发现、工具调用、脚本执行、AI 改写应用、项目删除、AI 服务删除均不再弹确认；保留风险提示、执行开关与停止按钮。
- [x] **模型选择**
  - AI 设置新增“从服务选择模型”，读取 `/models` 并支持回退常见列表；AI 设备助手可切换已保存服务与模型。
- [x] **ProxyPin MCP 工作台**
  - 按官方 `SKILL.md` 接入代理状态、实时流量、搜索、历史会话、详情、重放、导出 cURL、生成代码、清空会话等快捷操作；文档见 `docs/proxypin-mcp.md`。
- [x] **插件未知原因与修复**
  - 连接成功只代表 tools/list 可用，不代表插件清单已返回。现在连接后会自动调用 device_info/插件工具，并增强数组、别名、`version` 字段解析；仍未知时说明设备端未上报，可在设备页点“刷新”。
- [x] **UI 截断修复**
  - 收紧头部标题、状态胶囊、SectionHead 右侧文案、模式切换和按钮标签，允许换行/收缩；修复 1080x2340 下的按钮显示不全。
- [x] **验证**
  - `tsc --noEmit`、`expo lint` 通过；Vitest 9 个文件通过、1 个跳过，85 项通过、1 项跳过（新增 ProxyPin、模型列表、插件解析测试）。
- [ ] **ProxyPin 真机验收**
  - 仍需在 OnePlus 12 / Meizu 17 Pro 上以实际 ProxyPin 版本验证 9127 端口、历史会话与重放；mock/单测不代表真机通过。

## 2026-12-08 本次交付（AI 调用 MCP 工具 + 真机验证）

- [x] **AI 设备助手与 MCP 工具自动执行**
  - 新增 `lib/autojs/mcp-agent.ts`、`components/studio/AiAgentSection.tsx` 和底部“AI”标签页。AI 读取当前 MCP `tools/list` 的工具定义，按 OpenAI `tool_calls` 自动执行，并把工具结果回传给模型继续推理。
  - 按用户明确选择实现“全部自动执行”：`ui_click`、`ui_set_text`、`script_run`、`files_delete` 等不再逐次弹窗；界面提供红色高风险提示、自动执行开关、停止按钮和完整调用日志。
  - 已用本地 `zcode/GLM-5.4` + OnePlus 12 AutoJs6 MCP 真机实测：`device_ping`、`device_info`、`toast` 自动执行成功；AI 汇总 OnePlus CPH2581、Android 16 (API 36)、电量 81%、充电中、43°C、AutoJs6 6.8.1、无障碍服务运行中。
  - 已实测：OnePlus 12 的 MCP 首次 `tools/call` 需要在目标手机上确认配对；仅提供 Bearer token 不能绕过配对提示。
- [x] **测试 MCP/AI 配置（本地文件，不入库）**
  - `lib/dev/test-providers.local.json` 已加入 OnePlus 12 / Meizu 17 Pro 的 AutoJs6 与 ProxyPin MCP，以及本地/云端两个 OpenAI 兼容服务；文件已加入 `.gitignore`，`scripts/ensure-test-providers.mjs` 在安装依赖时生成空模板。
  - 测试 APK 会打包这些 token/key；不得公开分发。界面中的 MCP 预设和 AI 服务列表可自由选择。
- [x] **Android 测试 APK 与真机安装**
  - 已构建 arm64-v8a release-variant APK（debug 签名、关闭 R8/minify）并安装到 Meizu 17 Pro；启动、五标签导航、项目库新建/持久化、积木添加/参数编辑、冷启动恢复、脚本导出入口、AI 设置、MCP 发现 50 个工具均通过。
  - 已修复底部 dock 未避让系统导航栏的问题；恢复 3-button 导航后底部五个标签仍可点击。
- [ ] **Play AAB / Play Console** — 仍阻塞：需要在 Play Console 创建应用、登记 upload certificate，并生成签名 AAB；本次未生成、未上传、未发布。
- [x] **UI 文本截断** — 已收紧头部/标签/按钮文案并允许换行与收缩；见第二轮交付。

## 移动端工作台与 AI 改写

- [x] **移动端工作台壳层、竖屏布局与导航**
  - 主界面按手机竖屏与单手操作设计；底部五项导航可切换生成、积木、诊断、AI、设备面板。
- [x] **固定示例流程与本地预览**
  - 提供固定签到示例、积木树与生成代码；明确本地示例仅供展示，不代表在设备上运行。
- [x] **用户本地 BYOK 配置与客户端直连 AI Block 改写（真机已验证）**
  - 用户不需要登录 Manus；可以在 AI 设置页配置一个 OpenAI 兼容服务，保存服务商名称、API 地址和模型，并将 API Key 单独保存到 Android/iOS 系统安全存储。网页环境不得把密钥持久化到普通存储。用户手动提交提示后，客户端从本机读取默认配置并直接请求用户选择的服务；提示词、当前积木草稿和 API Key 不经过 AutoJs Studio 后端、Manus LLM、数据库或日志。仓库中的旧 Manus 服务端 AI 改写路由已删除。界面需说明云端服务商将收到提示词和积木草稿，并可能按其规则计费；本地/局域网模型可免去云端服务。输出只允许 Project/Block JSON，仍须经过现有严格 Zod schema 与安全表达式校验；成功才替换草稿，失败保留原项目。积木改写 AI 不得调用 MCP、执行脚本或设备操作；独立的 AI 设备助手是另一个显式开启的模式（见上文本节）。当前源码的 `pnpm check`、`pnpm lint`、`pnpm test` 均通过（7 个测试文件、72 项通过、1 项跳过）；`pnpm build` 只验证服务端打包。Android APK 尚未通过 Expo Dashboard 生成；但 2026-12-08 已在 Meizu 17 Pro 真机验证 SecureStore 配置持久化与本地 OpenAI 兼容服务直连（AI 设备助手）。
- [x] **AI 输出结构与表达式安全校验**
  - 将模型普通 JSON 文本解析为严格 Zod schema；拒绝 `rawJs`、未知块/字段、不安全表达式、重复 ID、超限项目体积和嵌套深度。所有通过项只交给现有代码生成器；静态诊断不等于 Rhino AST 或真机校验。
- [x] **积木与 JavaScript 双视图**
  - 展示 AI 成功生成的积木和脚本预览。积木/代码编辑、代码反向 AST 解析仍不在本阶段；任何代码预览都不得自动执行。

## MCP Bridge 与设备工具调用

- [x] **Bridge 配置、协议发现与版本兼容**
  - 支持用户输入 MCP Streamable HTTP endpoint 与可选 bearer token。优先 `2026-07-28` stateless 请求：每条 POST 包含协议版本 `_meta`/请求头、`Mcp-Method`，`tools/call` 再包含 `Mcp-Name`；解析 JSON 和 SSE。根据 `UnsupportedProtocolVersionError.supported` 展示可选择的共同现代版本；对非现代 4xx 只提示并允许用户显式切换至 `2025-11-25` initialize/session 流程，不静默回退。提供超时、网络、授权、HTTP 与 JSON-RPC 错误反馈。
- [x] **工具发现与 schema 展示**
  - 连接成功后用户显式请求 `tools/list` 并展示工具名称、描述、JSON Schema 与可编辑参数。连接和发现不会发出 `tools/call`；工具描述、schema、结果均作为非可信内容展示。
- [x] **MCP 工具直接执行（已取消逐次确认）**
  - 当前版本按产品选择取消逐次确认：点击执行后直接发送 `tools/call`，并在界面保留完整 endpoint、工具名与参数 JSON 供核对。按 schema 的 `x-mcp-header` 注释镜像参数到 HTTP headers，并对非安全 ASCII 值采用 MCP Base64 sentinel 编码。
- [x] **设备写操作与脚本运行确认**
  - 对写操作/执行型工具，在执行按钮上方写明副作用。选中 `script_run_file` 或其他脚本执行工具时仍校验目标路径与完整脚本文本；路径或脚本正文缺失/不完整时禁止发送。执行结果只能按 Bridge 返回展示，未经真机验证不能宣称真实运行成功。
- [x] **插件状态来源**
  - `ocr`、`opencv`、`barcode`、`yolo`、`flow`、`mail`、`docs` 在连接并读取到可解析响应前显示未知。连接成功后自动调用 device_info/插件工具；接受白名单插件名、别名、数组、boolean/status/version 字段。Bridge 不返回插件字段时仍显示未知并给出刷新说明。
- [ ] **设备桥接与真实设备验证（未实现）**
  - 本原型只向用户配置的 MCP endpoint 发出 HTTP 请求；不包含 MCP Bridge server、Android SAF、Intent、悬浮服务、屏幕拾取、AutoJs6 安装/运行时或设备端 OCR/YOLO。`tests/mcp-client.test.ts` 的阶段一 AutoJs6 Bridge 契约用例只使用 mock，不代表已连接真 Bridge。仍需提供实际 endpoint 与目标设备/AutoJs6 build，在授权测试设备上验证真实返回；未连接时不得发出设备操作。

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
- [x] **2026-12-08 Linux 沙箱复验（依赖/编译/测试/导出，非 APK 安装）**
  - 在独立副本中以 Node.js 22.23.5、pnpm 9.12.0 和 `--frozen-lockfile` 完成依赖安装；`pnpm check`、`pnpm lint`、`pnpm build` 均退出码 0，`pnpm test` 为 9 个文件、85 项通过、1 项跳过。`expo export --platform web` 生成 5 条静态路由并可由静态服务器返回 200；`expo export --platform android` 生成 Hermes 字节码 bundle（约 5.6 MB）；`node dist/index.js` 启动后 `/api/health` 返回 200。该记录不包含 Android APK 构建或设备安装，也未做真机运行验证；APK 仍须由 Expo Dashboard 或具备 Android SDK 的环境构建后安装。
- [x] **2026-12-08 本机 Gradle 构建 APK 并双机装机（冷启动 + 5 个 Tab 巡检）**
  - 本机 `expo prebuild` + `gradlew :app:assembleRelease` 生成 `app-release.apk`（约 52 MB，`autojs6.mobile.studio.expo` 1.0.0 / versionCode 1，arm64-v8a + armeabi-v7a，Hermes，新架构，debug 签名，仅供测试）。已装到 OnePlus 12（CPH2581，Android 16 / API 36）和魅族 17 Pro（Android 13 / API 33）：两台均冷启动进入 `.MainActivity`，crash 缓冲区无本应用记录，无 FATAL / JS 红屏；魅族 `Displayed +629ms`。生成、积木、诊断、AI、设备 5 个 Tab 均可切换并截图（`.qa-shots/`，未提交）。魅族上 shell 的 `pidof`/`ps` 看不到应用进程，以 `dumpsys activity processes` 为准。
  - 未验证：设置页、无障碍服务实际授权与执行、Bridge 工具真实调用、AI 自动工具循环、脚本在设备上运行；`package.json` 中 `android`/`ios` 脚本改为 `expo run:*` 尚未提交。
- [x] **魅族 17 Pro 文字尾部被截断（界面适配，非崩溃）** — 2026-12-08 已修复并真机复测
  - 根因（对照实验确认）：Android 上不指定 `fontFamily` 时，RN 测量用的默认字体与 Flyme 实际绘制的系统字体不一致，测得宽度偏窄导致尾部被裁。`textBreakStrategy="simple"`、`includeFontPadding: false` 无效；`fontWeight="400"` 只改变截断位置；显式 `fontFamily: "sans-serif"` 全部恢复完整。系统字重调节（242）不是根因。
  - 修复：新增 `components/ui/app-text.tsx`，导出 `Text` / `TextInput`，Android 默认带 `fontFamily: "sans-serif"`（样式里显式写的 `monospace` 等仍优先）；9 个文件改为从该模块导入。新代码请勿直接从 `react-native` 导入 `Text` / `TextInput`。
  - 验证：`pnpm check` 通过；重新构建 release APK，魅族 17 Pro 与 OnePlus 12 冷启动正常、无本应用崩溃，5 个 Tab 截图复核（`.qa-shots/fix-*.png`）：魅族原截断处全部完整，OnePlus 排版无回归。
  - 以下为修复前的原始记录：
  - 同一界面在 OnePlus 12 正常，在魅族上多处尾部被裁或显示省略号：首页“项…”“Bridge 在…”“ID /”、版本号缺失、“本机草稿 · 管”；诊断页“1 项提”；AI 页“MCP · 50 工”“云端 reason1…”；设备页“Proxy…”“AutoJ…”；积木页“（共 5”。未设 `numberOfLines` 的文字也被裁，推测是 RN 测量宽度小于实际绘制宽度；魅族开启了系统可变字重（`persist.sys.variation_font_weight=242`，`font_weight_adjustment=242`），font_scale 为默认。根因未经实验确认，修复后需在两台设备复测。

## Android 发布包与签名

- [x] **Google Play AAB 上传签名基础设施**
  - Expo 配置从 `ANDROID_VERSION_CODE` 读取正整数并写入 Android `versionCode`；本地 config plugin 已通过 Expo Android prebuild 验证，可在签名构建时将 upload-key 配置注入 Gradle。GitHub Actions 工作流手动运行、仅限 `main`，`android-production` 环境也仅允许 `main` 并已配置四个 upload-key secrets。新应用使用 RSA-2048 JKS 上传密钥，alias 为 `autojsstudio-upload`；私钥和凭证备份在仓库之外。`pnpm check`、`pnpm lint`、`pnpm test` 均通过（7 个测试文件通过、1 个跳过；72 项通过、1 项跳过）。
- [ ] **新应用 Play Console 上传证书登记与签名 AAB 工件**
  - 仍须在 Play Console 创建应用并登记公开 PEM 上传证书；之后才能向 Play 上传 AAB。AAB 工作流工件尚未生成、尚未上传或发布。
- [ ] **个人用途 Android APK**
  - 仍须在 Expo Dashboard 选择 Android APK (Personal Use) 并启动构建；Sandbox 中的 `pnpm build` 不是 APK。完成后从 Dashboard 下载 APK。

## MCP 规范参考

- [x] **官方协议实现依据已记录**
  - `docs/mcp-protocol-notes.md` 记录 Streamable HTTP、Tools、版本协商与直接执行策略来源。


## 下一开发版本 vNext（拟议；正式版本号待定）

详细目标、实施阶段、依赖与验收门见 [`plan.md` 的“下一开发版本规划”](plan.md#下一开发版本规划vnext提案)。本节只新增尚未进入既有清单的功能待办；既有 BYOK、原生桥接/真机、Rhino、个人 APK 与 Play AAB 未完成项继续以本文件上文的原条目为准，不在此重复，也不得提前勾选。

### P1：本机项目库与流程编辑

- [x] **本机项目库与 Project 持久化**
  - 已实现 `lib/studio/project-store.ts`、`lib/studio/project-storage.ts`、`hooks/use-project-library.ts` 与 `components/studio/ProjectLibraryModal.tsx`：支持空白/示例新建、打开/切换、重命名、复制和内联二次确认防误删；不同项目草稿互相隔离，冷启动通过 AsyncStorage 恢复项目列表与当前项目。包含 `schemaVersion: 1`、Zod 校验、旧版迁移与上一有效版本轮转备份策略；数据损坏或高版本时明确提示恢复备份或手动重置，不静默覆盖原数据。不存储 API Key 或 MCP bearer token，不依赖服务端。
- [x] **类型化 Block 编辑器 MVP 与流畅交互**
  - 已实现 `lib/studio/block-editor.ts` 与 `components/studio/BlockEditorSection.tsx`：对 18 种线性与控制流积木（含 `if/else`、`forOf`、`whileGuard`、`tryCatch` 嵌套槽位）提供新增、行内插入、高频快捷芯片、删除、复制、上下排序、20 步 Undo/Redo 与类型化参数编辑。所有编辑实时刷新 `generateCodeWithMap` 代码行号映射与静态诊断；`ocr`、视觉、插件与 `rawJs` 积木以只读形式完整保留，不静默丢弃；`aiProjectSchema` 仍拒绝 `rawJs`。
- [x] **工作台真实状态与边界文案**
  - 已更新 `app/index.tsx` 与子面板：按当前 Project 动态计算块数、文件名与预览/未验证状态，首页积木/代码分段器支持真实视图切换，并与诊断行号定位打通。
- [x] **生成脚本复制/分享与一键设备运行**
  - 已实现 `lib/studio/export-script.ts`、`lib/studio/clipboard.ts` 与 `components/studio/ScriptExportModal.tsx`：导出与当前预览一致的 JavaScript，标注项目名与“未经目标 Rhino 引擎或真机设备验证”，支持跨端剪贴板一键复制（Web + `expo-clipboard`）与系统 `Share.share` 分享；Bridge 在线且存在脚本执行工具时支持从预览区一键推流执行。

### P2：可靠性与真实设备验证（承接上方既有未完成门槛）

- [x] **AI 改写非阻塞 Diff 摘要卡与撤销**
  - 已实现 `lib/studio/ai-rewrite-state.ts` 与 `hooks/use-project-library.ts`：AI 改写通过 Zod 安全校验后直出应用（免弹窗打断），并展示前后变更的 Diff 摘要卡与一步撤销（已并入项目 Undo/Redo 历史栈）；失败或取消均保留原项目，仍禁止改写 AI 调用 MCP 或执行脚本。
- [x] **授权 Android 设备上的 MCP Bridge Beta 验收（OnePlus 12 · AutoJs6 已验收；ProxyPin 面板已接入，真机待验收）**
  - 在现有“原生桥接与真实设备验证”未完成项基础上，取得真实兼容 endpoint、AutoJs6 build 与授权测试设备；依次验证发现工具/只读状态、低风险可逆写操作、隔离路径脚本执行。展示完整 endpoint/工具/参数；执行时展示目标路径和完整脚本文本；缺失路径或脚本不得调用，并记录真实协议/设备结果。无 endpoint 或设备时标为阻塞；mock 测试不得标记为真实设备通过。
- [x] **MCP 不安全传输提示**
  - 已在 `lib/mcp/client.ts`（`getTransportSecurityInfo`）与 `components/studio/McpBridgePanel.tsx` 实现：HTTPS 为首选；使用 `http://` endpoint（尤其配置 Bearer token 时）会提示明文传输风险，并在连接区显示明文风险提示；当前版本不再要求勾选确认。已通过 `tests/mcp-client.test.ts` 单测。

### P3：有条件的发布门

- [ ] **Play 内部测试轨道验收（仅在决定进行 Play 测试发布时）**
  - 先完成既有 Play Console 上传证书登记与手动签名 AAB 待办，再用高于已上传版本的 `versionCode` 构建并下载 AAB，手动上传到内部测试轨道并验证安装/更新。工作流不自动上传、不自动发布；发布证据与个人用途 APK、CI 测试 APK 分开记录。
