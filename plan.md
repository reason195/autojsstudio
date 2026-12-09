# AutoJs6 Mobile Studio — 实施与设计计划

## 蓝图与技术边界

基于 Expo Router / React Native / TypeScript / StyleSheet（统一 Obsidian × Acid Lime 设计令牌）的纯客户端应用，开发时只运行 8081 Metro/Web Preview；不包含项目后端（原模板的 3000 Express/tRPC API 及零引用的 NativeWind 样板均已移除）。Expo 工程仍是可交互的工作台应用；Android 原生系统能力不在本仓库范围内，设备端 AutoJs6 安装/运行时仍须用户部署的 Bridge。

## 2026-12-09 第四轮变更（Studio 架构收口、UI 焕新与 DX 闭环）

- **依赖与架构收口**：移除零引用依赖（`expo-audio`、`expo-video`、`expo-notifications`、`expo-image`、`expo-keep-awake`、`expo-symbols`、`react-native-svg`、`nativewind`、`tailwindcss`），接入 `expo-clipboard` 解决原生复制；建立 `lib/shared/guards.ts`、`lib/autojs/openai-client.ts`、`ALL_BLOCK_TYPES`/`AI_BLOCK_TYPES` 单一事实来源；`lib/dev/test-providers.ts` 仅在 `__DEV__` 下条件加载，防止本地测试密钥进入生产 bundle。
- **并发与存储可靠性**：新增 `hooks/use-project-library.ts` 统一管理串行保存、20 步内存 Undo/Redo 历史栈与防竞态 AI 改写；`saveProjectLibrary` 写入前旋转上一份有效主库至 `BACKUP_KEY`；修复跨设备切换时的插件状态污染与 `AiAgentSection` 生命周期清理。
- **UI/UX 设计系统焕新**：新建 `constants/studio-theme.ts` 与 `components/ui/` 五大原子组件（`StudioCard`/`StudioButton`/`StatusBadge`/`SheetModal`/`ToastBanner`），全站改用 Feather 线性矢量图标与规范排版比例尺，支持宽屏（`>= 900px`）左侧导航 + 双栏实时代码预览。
- **DX 闭环能力**：新增 `generateCodeWithMap` 行号映射与积木/代码/诊断联动定位；支持从代码预览区一键调用 MCP `script_run`/`script_run_file` 执行脚本；AI 改写展示非阻塞 Diff 摘要卡与一键撤销；AI 设备助手支持多轮追问；MCP 工具支持 Schema 驱动表单与 JSON 切换及无 Token 地址历史；ProxyPin 抓包支持直出带敏感头脱敏的 AutoJs6 `http.request` 代码片段。

## 2026-12-08 第二轮变更（已实现）

- 参考工程使用独立标识 `autojs6.mobile.studio.expo`，scheme 为 `autojs6studioexpo`，可与原生应用同机共存。
- 移除 Manus 模板运行时、OAuth 回调页和设置页 Manus 文案；保留纯 BYOK 的本地 AI 配置。
- MCP 客户端在 App 启动后自动连接默认 Bridge，自动 `tools/list` 并在 modern/legacy 之间回落；连接后自动读取 `device_info`/插件工具。
- 按产品要求移除逐次确认：工具发现、工具调用、脚本执行、AI 改写应用、项目/配置删除都直接执行。风险提示、自动执行开关、停止按钮和完整调用日志保留。
- 新增模型选择：AI 设置从 `/models` 拉取列表，AI 设备助手切换服务与模型。
- 新增 ProxyPin 抓包工作台：按官方 `SKILL.md` 接入代理状态、流量、搜索、历史、详情、重放、cURL/代码导出。
- UI 收紧头部、标签、SectionHead 与按钮文案，允许换行/收缩，修复小屏截断。
- 新增 `docs/proxypin-mcp.md`、`docs/expo-removal.md`；新增 ProxyPin/模型/插件解析测试。

## 2026-12-08 第三轮变更（代码清理）

- 移除未使用的模板后端：`server/`、`drizzle/`、`shared/`、`drizzle.config.ts`，以及客户端的 tRPC/React Query Provider、`lib/trpc.ts`、`lib/_core/api.ts`、`lib/_core/auth.ts`、`constants/runtime.ts`、`constants/const.ts`；客户端此前没有调用任何后端接口。
- 删除 `dev:server`、`build`、`start`、`db:push` 脚本及 express、@trpc/*、drizzle、mysql2、superjson、axios、jose 等依赖；CI 不再构建 API 服务。
- 删除仅测试后端的 `tests/cors.test.ts`、`tests/auth.logout.test.ts`。
- 删除 `app/dev/theme-lab.tsx` 调试路由和隐藏的 Tab 布局，工作台移至 `app/index.tsx`；同时移除只被它们使用的 Expo 模板组件与图片。
- QA/构建探针脚本移至 `scripts/qa/`，设备序列号改由参数或 `QA_DEVICES` 传入。

## 实施架构

- `app/`：Expo Router 屏幕与导航；单一竖屏工作台承载 AI 描述、Blocks/代码预览、诊断与设备状态。
- `app/index.tsx`：工作台及面向手机的本地交互；根 Stack 只有这一个路由。
- `lib/autojs/`：`models.ts` 定义 Project / Block / DevicePlugins；`codegen.ts` 把受限 Block DSL 转为 AutoJs6 6.8+ JavaScript；`diagnose.ts` 使用 Acorn AST 与 eslint-scope 提供有边界的作用域、未解析标识符、循环控制流、不可达语句及图像资源生命周期线索；它不等于 Rhino parser/类型检查或实际运行验证。
- `lib/studio/`：固定示例流程与界面状态；AI 改写成功后才替换当前 Project，失败时保留原内容。
- `lib/autojs/ai-service-store.ts`：将服务商、API 地址、模型等配置与 API Key 分开保存；API Key 仅通过 Expo SecureStore 留在设备本地，Web 不降级写入普通存储。
- `lib/autojs/direct-rewrite.ts`：设备端直接向用户配置的 OpenAI 兼容服务发送改写请求；设定超时、错误脱敏、输入长度限制，并把普通 JSON 文本交给严格 Zod schema 校验。AI 无 MCP tools 权限，不生成或执行任意 JavaScript。
- `components/studio/AiServiceSettings.tsx`：本机 AI 服务的添加、编辑、连通测试、设为默认和删除界面。
- `lib/mcp/`：客户端 Streamable HTTP。首选 `2026-07-28` 无状态请求；按现代协议错误选择服务端声明的共同版本；对现代请求返回非现代 4xx 的 endpoint 通过 legacy `2025-11-25` initialize/session 流程兼容。处理 JSON/SSE 响应、超时、错误、协议 metadata、标准 HTTP 镜像头及 MCP 工具 schema 中的 `x-mcp-header` 参数镜像。
- `components/studio/McpBridgePanel.tsx`：Bridge endpoint 和可选 bearer token 输入、连接与 `tools/list` 发现、工具参数编辑、确认与结果界面。token 仅保存在组件内存，不持久化、不发送至项目服务端或 LLM。
- `tests/`：覆盖代码生成/诊断、AI Block schema 和表达式 allowlist、MCP 请求/版本/SSE 行为，以及用户确认前不触发 `tools/call`。

数据模型仍支持 `Project.root/modules` 与 `Block.body/else/catch`；生成器可能支持 `rawJs` 供手动编辑用途，但 AI schema 必须排除 `rawJs`。代码生成和诊断均不等于 Rhino AST 校验或真机执行。

## AI 与设备桥接安全边界

用户明确提交提示后，客户端才使用设备内默认配置向用户指定的 OpenAI 兼容模型服务发送一次请求。提示词把用户文本、项目内容当作数据，模型不得生成任意 JavaScript，也不接收 MCP 工具定义；返回文本经严格 Zod schema 校验后才替换本地草稿。API Key 不经 AutoJs Studio 服务端、Manus LLM、数据库或日志；云端模型仍会收到用户提示与当前积木草稿，并按其服务条款与计费规则处理。AI 改写只产出 DSL 和预览代码，不连接 Bridge、不写设备、不运行脚本。网页预览不持久化密钥，原生端使用系统安全存储。2026-12-08 更新：新增独立的 AI 设备助手；用户显式开启自动执行后，模型可连续调用 MCP 工具（含写操作/脚本），不逐次确认；积木改写路径仍保持上述限制。开发测试需使用 mock；用户主动在线调用会产生用户选定服务商的请求/费用。

MCP 工具清单、输入 schema 和结果均为不可信数据。积木改写 AI 不会自动发现或调用 MCP；独立的 AI 设备助手在用户显式开启自动执行后，可以连续调用已发现的 MCP 工具。手动连接或发现工具不会调用 `tools/call`。当前版本按产品选择不再逐次确认：执行按钮会展示当前 Bridge 的完整 URL、工具名和完整参数 JSON，点击后直接发送请求。工具 schema 的 `x-mcp-header` 参数按当前规范镜像到 HTTP headers，并对非安全 ASCII 值使用 Base64 sentinel 格式。

运行/写入脚本的 MCP 工具（如服务器确实提供 `script_run_file`）仍校验完整脚本正文和目标文件路径；payload 无法证明目标路径和完整脚本文本时不调用。积木改写 AI、预览、诊断、Bridge 连接或 `tools/list` 本身都不得运行脚本；独立的 AI 设备助手是另一个显式开启的自动执行模式。当前客户端不能代替用户部署/授权的 Android Bridge、SAF、Intent 或 AutoJs6 服务。

## 设计

采用既定的深色精密仪器台。核心原则：手机单手优先；清晰区分预览/调用/执行状态；代码与积木相互对应；任何未接入原生能力都如实标注。炭黑蓝灰为底，AutoJs 荧光黄绿用于主要操作，青蓝用于设备/视觉信息，橙红仅表风险。布局采用竖向工作流叙事；积木编号/短色线作为签名元素，诊断用紧凑级别与边色。按钮均以显式用户动作触发；执行区应可读完整参数和脚本，不靠默认选中或误触。动效克制（150–220ms），尊重减少动态效果。系统无衬线用于 UI，等宽字体用于脚本/参数。品牌定位：为 AutoJs6 作者服务的掌上编排与诊断台，可靠、利落、透明；口吻工程化且友好。Logo 使用简洁节点/脚本括号符号；品牌色 `#C6F36A`。

## 项目结构

```text
app/
  index.tsx                       # 工作台、自然语言改写、预览与导航
components/studio/
  AiServiceSettings.tsx           # 本机 AI 配置与 Key 管理
  McpBridgePanel.tsx              # Bridge 配置、自动连接、工具发现与直接执行
lib/autojs/
  models.ts codegen.ts diagnose.ts # 数据模型、生成器、静态诊断
  ai-service-store.ts direct-rewrite.ts # 本机安全存储与 BYOK 改写
lib/mcp/
  client.ts                       # Streamable HTTP、版本协商、JSON/SSE
lib/studio/sample-project.ts      # 本地示例流程
docs/mcp-protocol-notes.md       # 官方协议实现依据
scripts/withAndroidUploadSigning.js # Expo config plugin；仅 CI 签名构建配置 Play upload key
scripts/qa/                       # 本机真机 QA 与构建探针脚本（设备由参数或 QA_DEVICES 指定）
.github/workflows/android-play-aab.yml # main-only 手动构建签名 AAB artifact
docs/android-play-release.md      # Play upload secrets 与 AAB 发布说明
tests/                            # Vitest 单元与 mock 测试
```

## Android 发布与签名

- 个人用途 APK 仍通过 Expo Dashboard 的 Android APK (Personal Use) 构建流程生成。
- Google Play AAB 由 `.github/workflows/android-play-aab.yml` 在 `main` 上手动构建；`app.config.ts` 校验 `ANDROID_VERSION_CODE` 并写入 Android `versionCode`，本地 config plugin 仅为该 CI 签名任务注入 upload-key signing config。
- 新应用的 RSA-2048 JKS upload keystore 已在仓库外生成；GitHub `android-production` Environment 已限制到 `main` 并配置四个上传签名 secrets。私钥及含凭证文件不入库。
- 尚未完成 Play Console 的上传证书登记，也尚未生成 AAB 工件；不得把未登记证书描述为可直接向 Play 上传。

## 当前阶段交付

当前 AI 改写方向为本机 BYOK：主界面使用设备端安全存储中的用户配置直接请求其 OpenAI 兼容服务；不要求 Manus 登录，不使用 Manus 内置模型或项目额度。仓库不包含项目后端，AI 与 MCP 请求都不经过项目服务端。移除后端及其 2 个测试文件并重装依赖后，2026-12-09 本地验证中 `pnpm check`、`pnpm lint`（0 error、2 warning）与 `pnpm test` 均通过（9 个测试文件、62 项通过、0 项跳过）。正式个人用途 APK 尚未通过 Dashboard 生成；但本地已构建并安装 arm64 测试 APK，且 2026-12-08 已在 Meizu 17 Pro 真机验证 AI 设备助手连接 OnePlus 12 AutoJs6 MCP 并自动执行工具。Android APK 的 Dashboard 构建仍须由用户发起。AI 输出只可成为通过严格 schema 校验的本地 DSL 草稿；设备 Bridge 请求、文件写入和脚本执行仍各自遵循独立授权与确认边界。


## 下一开发版本规划（vNext，提案）

**规划基线：2026-12-08。** 本节是建议的开发顺序，不代表功能已实现或正式发布版本号已确定。`app.config.ts` 当前仍为 `1.0.0`；待下一版范围和发布目标确认后，再决定是否调整应用版本与 Android `versionCode`。

### 版本目标

把当前“固定示例 + AI 改写 + 代码预览”的 Expo 原型推进为**可管理本地项目、可直接编辑流程、可导出脚本，并能在明确授权条件下连接真实 AutoJs6 MCP Bridge 验证**的工作台。先建立可靠的本地创作闭环；再验收 BYOK 和设备桥接；不把原生运行时或设备权限能力混入未完成的 Expo 原型。

### 现状与规划依据（2026-12-09 同步）

- 本地项目库（AsyncStorage 持久化、轮转备份恢复、创建/切换/重命名/复制/删除与 20 步 Undo/Redo）与 18 种类型化积木 + 控制流嵌套编辑器均已落地，实时派生代码行号映射与静态诊断。
- BYOK、AI 非阻塞 Diff 摘要卡、AI 设备助手多轮调用、MCP 一键推流运行/Schema 表单与 ProxyPin 直出 AutoJs6 代码已落地；仍无本地内嵌 Rhino 引擎或 JavaScript → Blocks 反向 AST 解析器。
- CI 测试 APK、Dashboard 个人用途 APK 与 Play 签名 AAB 是不同产物。个人用途 APK 尚未生成，Play 上传证书登记和 AAB 构建仍待完成；ProxyPin 真机与完整 Rhino 6.8+ 兼容性矩阵仍待真机逐项验收。

### 推荐范围与顺序

#### 阶段 0：解锁原生验证（进入 Android 验收前）

沿用本计划后部 `TODO.md` 中既有未完成项：生成并安装 Android APK；验证原生 BYOK 配置；取得授权的 Android 测试设备、AutoJs6 版本和实际 Bridge endpoint。使用 mock 的测试仍标记为 mock；没有设备、endpoint 或用户授权时，应将真机任务标记为阻塞，不得用模拟结果代替。

BYOK 设备验收至少覆盖服务配置新增/编辑/设为默认/删除、进程重启后安全存储读取、请求成功/超时/授权失败时保留原项目，以及确认 API Key 不写入普通项目数据、日志或 AutoJs Studio 服务端。任何在线模型请求必须由测试者主动选择服务与模型；测试需说明提示词和当前草稿会发送给该服务并可能产生费用。

#### 阶段 1：本机项目库与可靠持久化（核心）

复用已安装的 `@react-native-async-storage/async-storage` 保存 Project 数据；不要把 API Key、MCP bearer token 或其他凭证放入 AsyncStorage。为本地项目文档加入 `schemaVersion`、Zod 校验和迁移策略。

验收结果：用户能从空白项目或示例创建项目，查看/切换、重命名、复制和删除项目（删除前确认）；切换屏幕、关闭并重启 App 后能恢复项目和当前选择；每个项目隔离保存，AI 成功改写只更新当前项目，AI 失败不更改原草稿；损坏或未知版本的数据有明确恢复提示，不得静默覆盖最后一份有效数据。所有数据留在设备本地，不要求 Manus 登录或项目服务端同步。

#### 阶段 2：积木编辑器 MVP（本地创作闭环）

先实现稳定的线性流程编辑：新增、删除、复制、排序积木，并通过类型化表单编辑参数。首批可编辑类型建议为 `waitForAccessibility`、`sleep`、`back`、`home`、`intent`、`clickSelector`、`swipe`。后续在同一阶段完成 `if/else`、`forOf`、`whileGuard`、`tryCatch` 的嵌套槽位编辑；复杂视觉/插件积木在设备兼容测试前可以只读展示，不允许静默丢弃参数。

每次修改都更新同一个 Project；生成代码和诊断必须从当前项目派生并即时刷新。编辑、保存、重载、重排及嵌套编辑均须有单元测试。动态显示实际块数，并把“可运行”“双向编辑”等未获真实运行/反向解析支持的文字改为准确的“代码预览”表述。AI schema 仍须排除 `rawJs`，不能因开放手动编辑而放宽 AI 输出限制。

#### 阶段 3：脚本导出与 AI 改写可恢复性

提供从当前项目复制/分享生成的 JavaScript 的路径（若需文件附件，再选择兼容 Expo SDK 58 的文件与分享实现并验证 Android/iOS 行为）。导出内容须与当前代码预览一致，标注项目名及“未经目标 Rhino/设备验证”；导出/取消不触发 MCP、设备写入或脚本运行。

建议为 AI 改写加入“预览候选 → 用户接受/放弃”或至少提供一步撤销，使它与手动编辑、自动保存共存。输出仍经过既有严格 schema 校验；失败、拒绝或取消时保留原项目。此项属于本版可用性增强，若影响项目库与编辑器交付，应优先保证前两阶段。

#### 阶段 4：MCP Bridge 真实设备 Beta（条件性范围）

仅针对用户自行部署并明确提供的兼容 Bridge endpoint 与授权测试设备；本版不默认新建原生 Bridge server，也不把 MCP 客户端描述成设备 runtime。依次验收连接/`tools/list` 不发送 `tools/call`、只读设备状态、一个可逆/低风险写操作、最后在隔离测试路径进行脚本执行。每次调用展示真实 endpoint、工具名、完整参数；运行脚本时显示完整脚本文本和目标路径；缺路径或缺完整脚本时禁止调用。确认后的失败/超时须反馈，不得因重试造成重复写入。

记录实际测试的 Android 版本、AutoJs6 build、Bridge 版本、MCP 协议版本、工具及结果；凭证和个人数据不进入测试报告。优先 HTTPS；如目标 Bridge 必须使用 HTTP，连接 bearer token 前应给出明确信息并取得单独风险确认，不应静默向不可信网络发送明文凭证。若 endpoint/设备不可用，保留阻塞项，不以 mock 结果关闭本任务。

#### 阶段 5：发布门（按发布目标启用）

先完成既有个人用途 APK 待办，安装并验证主要屏幕、冷启动项目恢复和原生 BYOK。只有决定进行 Play 测试发布时，才继续完成 Play Console 应用创建与上传证书登记、手动生成签名 AAB、下载工件并上传到内部测试轨道。上传证书登记和 AAB 发布待办仍以 `TODO.md` 与 `docs/android-play-release.md` 为准；工作流不自动上传或发布。

### 暂不纳入 vNext

- 独立 Kotlin/KMP 宿主、内嵌 AutoJs6/Rhino runtime 或本仓库自带 MCP Bridge server。
- Android SAF 任意目录浏览/授权、无障碍服务、悬浮窗/前台服务、屏幕拾取与原生 OCR/YOLO 插件接入。
- 完整 JavaScript → Blocks 反向 AST 解析、任意脚本编辑器或“静态诊断即 Rhino 兼容”的承诺。
- 用户账号、云同步、多设备协作，以及 Play 自动发布。

上述范围需要独立原生架构、设备权限和目标环境决策，不应以改 Expo Manifest 或通过 mock 测试替代。

### vNext 完成门槛

- `pnpm check`、`pnpm lint`、`pnpm test` 通过；新增项目序列化/迁移、编辑/代码生成一致性、AI 接受/撤销（若纳入）和 MCP 不调用/取消/重复调用保护测试。
- Android 构建安装后，至少在授权目标设备完成项目创建、保存、重启恢复、基础积木编辑与代码导出验收；BYOK 与在线服务分别记录真实设备/服务验证证据或明确标为阻塞。
- 真实 Bridge 操作只有在真实 endpoint 与设备证据齐全后才标为完成；mock、静态分析和 APK 构建成功均不能替代运行验证。
- 发布说明清楚区分个人用途 APK、CI 测试 APK 与 Play AAB；未完成 Play Console 登记时不宣称已可发布到 Google Play。
