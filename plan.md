# AutoJs6 Mobile Studio — 实施与设计计划

## 蓝图与技术边界

保留 WebDev Mobile 固定模板：Expo Router / React Native / TypeScript / NativeWind，8081 Preview 与 3000 Express/tRPC API。本项目不是 Kotlin/Jetpack Compose Android 工程；交付为可交互的 Expo 手机工作台原型，不得宣称为已可编译 Kotlin APK。SAF、Android 悬浮窗、屏幕拾取和设备端 AutoJs6 安装/运行时仍须 Android 原生工程或用户部署并授权的 Bridge 才能提供。

## 实施架构

- `app/`：Expo Router 屏幕与导航；单一竖屏工作台承载 AI 描述、Blocks/代码预览、诊断与设备状态。
- `app/(tabs)/index.tsx`：工作台及面向手机的本地交互；固定路由与模板结构不变。
- `lib/autojs/`：`models.ts` 定义 Project / Block / DevicePlugins；`codegen.ts` 把受限 Block DSL 转为 AutoJs6 6.8+ JavaScript；`diagnose.ts` 使用 Acorn AST 与 eslint-scope 提供有边界的作用域、未解析标识符、循环控制流、不可达语句及图像资源生命周期线索；它不等于 Rhino parser/类型检查或实际运行验证。
- `lib/studio/`：固定示例流程与界面状态；AI 改写成功后才替换当前 Project，失败时保留原内容。
- `lib/autojs/ai-service-store.ts`：将服务商、API 地址、模型等配置与 API Key 分开保存；API Key 仅通过 Expo SecureStore 留在设备本地，Web 不降级写入普通存储。
- `lib/autojs/direct-rewrite.ts`：设备端直接向用户配置的 OpenAI 兼容服务发送改写请求；设定超时、错误脱敏、输入长度限制，并把普通 JSON 文本交给严格 Zod schema 校验。AI 无 MCP tools 权限，不生成或执行任意 JavaScript。
- `components/studio/AiServiceSettings.tsx`：本机 AI 服务的添加、编辑、连通测试、设为默认和删除界面。
- `server/routers.ts`：保留 system/auth 通用路由；不再提供 Manus AI 改写端点。
- `lib/mcp/`：客户端 Streamable HTTP。首选 `2026-07-28` 无状态请求；按现代协议错误选择服务端声明的共同版本；对现代请求返回非现代 4xx 的 endpoint 通过 legacy `2025-11-25` initialize/session 流程兼容。处理 JSON/SSE 响应、超时、错误、协议 metadata、标准 HTTP 镜像头及 MCP 工具 schema 中的 `x-mcp-header` 参数镜像。
- `components/studio/McpBridgePanel.tsx`：Bridge endpoint 和可选 bearer token 输入、连接与 `tools/list` 发现、工具参数编辑、确认与结果界面。token 仅保存在组件内存，不持久化、不发送至项目服务端或 LLM。
- `docs/native-blueprint.md`：后续 Android/KMP 工程目录、依赖建议和原生桥接边界；不是当前 Gradle 工程。
- `tests/`：覆盖代码生成/诊断、AI Block schema 和表达式 allowlist、MCP 请求/版本/SSE 行为，以及用户确认前不触发 `tools/call`。

数据模型仍支持 `Project.root/modules` 与 `Block.body/else/catch`；生成器可能支持 `rawJs` 供手动编辑用途，但 AI schema 必须排除 `rawJs`。代码生成和诊断均不等于 Rhino AST 校验或真机执行。

## AI 与设备桥接安全边界

用户明确提交提示后，客户端才使用设备内默认配置向用户指定的 OpenAI 兼容模型服务发送一次请求。提示词把用户文本、项目内容当作数据，模型不得生成任意 JavaScript，也不接收 MCP 工具定义；返回文本经严格 Zod schema 校验后才替换本地草稿。API Key 不经 AutoJs Studio 服务端、Manus LLM、数据库或日志；云端模型仍会收到用户提示与当前积木草稿，并按其服务条款与计费规则处理。AI 改写只产出 DSL 和预览代码，不连接 Bridge、不写设备、不运行脚本。网页预览不持久化密钥，原生端使用系统安全存储。开发测试需使用 mock；用户主动在线调用会产生用户选定服务商的请求/费用。

MCP 工具清单、输入 schema 和结果均为不可信数据。AI 不会自动发现或调用 MCP。手动连接或发现工具不会调用 `tools/call`。每次工具调用都必须先通过 UI 展示当前 Bridge 的完整 URL、工具名和完整参数 JSON，再由用户对该次调用单独确认；用户取消时不得发送请求。工具 schema 的 `x-mcp-header` 参数按当前规范镜像到 HTTP headers，并对非安全 ASCII 值使用 Base64 sentinel 格式。

运行/写入脚本的 MCP 工具（如服务器确实提供 `script_run_file`）须在单独确认界面额外突出显示完整脚本正文和目标文件路径；确认后才向用户配置的 Bridge 发请求。若 payload 无法证明目标路径和完整脚本文本已显示，不调用。AI 改写、预览、诊断、Bridge 连接或 `tools/list` 都不得运行脚本。当前客户端不能代替用户部署/授权的 Android Bridge、SAF、Intent 或 AutoJs6 服务。

## 设计

采用既定的深色精密仪器台。核心原则：手机单手优先；清晰区分预览/调用/执行状态；代码与积木相互对应；任何未接入原生能力都如实标注。炭黑蓝灰为底，AutoJs 荧光黄绿用于主要操作，青蓝用于设备/视觉信息，橙红仅表风险。布局采用竖向工作流叙事；积木编号/短色线作为签名元素，诊断用紧凑级别与边色。按钮均以显式用户动作触发；确认弹窗应可读完整参数和脚本，不靠默认选中或误触。动效克制（150–220ms），尊重减少动态效果。系统无衬线用于 UI，等宽字体用于脚本/参数。品牌定位：为 AutoJs6 作者服务的掌上编排与诊断台，可靠、利落、透明；口吻工程化且友好。Logo 使用简洁节点/脚本括号符号；品牌色 `#C6F36A`。

## 项目结构

```text
app/
  (tabs)/index.tsx               # 工作台、自然语言改写、预览与导航
components/studio/
  AiServiceSettings.tsx           # 本机 AI 配置与 Key 管理
  McpBridgePanel.tsx              # Bridge 配置、工具发现、逐次确认
lib/autojs/
  models.ts codegen.ts diagnose.ts # 数据模型、生成器、静态诊断
  ai-service-store.ts direct-rewrite.ts # 本机安全存储与 BYOK 改写
lib/mcp/
  client.ts                       # Streamable HTTP、版本协商、JSON/SSE
server/
  routers.ts                      # 仅 system/auth 通用路由，无 AI 改写端点
lib/studio/sample-project.ts      # 本地示例流程
docs/mcp-protocol-notes.md       # 官方协议实现依据
docs/native-blueprint.md          # 原生实现蓝图（非 Gradle 工程）
scripts/withAndroidUploadSigning.js # Expo config plugin；仅 CI 签名构建配置 Play upload key
.github/workflows/android-play-aab.yml # main-only 手动构建签名 AAB artifact
docs/android-play-release.md      # Play upload secrets 与 AAB 发布说明
tests/                            # Vitest 单元与 mock 测试
```

## Android 发布与签名

- 个人用途 APK 仍通过 Expo Dashboard 的 Android APK (Personal Use) 构建流程生成；Sandbox 中的服务端 `pnpm build` 不是 APK 构建。
- Google Play AAB 由 `.github/workflows/android-play-aab.yml` 在 `main` 上手动构建；`app.config.ts` 校验 `ANDROID_VERSION_CODE` 并写入 Android `versionCode`，本地 config plugin 仅为该 CI 签名任务注入 upload-key signing config。
- 新应用的 RSA-2048 JKS upload keystore 已在仓库外生成；GitHub `android-production` Environment 已限制到 `main` 并配置四个上传签名 secrets。私钥及含凭证文件不入库。
- 尚未完成 Play Console 的上传证书登记，也尚未生成 AAB 工件；不得把未登记证书描述为可直接向 Play 上传。

## 当前阶段交付

当前 AI 改写方向为本机 BYOK：主界面使用设备端安全存储中的用户配置直接请求其 OpenAI 兼容服务；不要求 Manus 登录，不使用 Manus 内置模型或项目额度。仓库服务端不再提供 Manus AI 改写端点。当前源码的 `pnpm check`、`pnpm lint` 与 `pnpm test` 已通过；测试为 5 个文件、61 项通过、1 项跳过。`pnpm build` 验证的是 Express/tRPC 服务端产物，不是 Android APK。正式个人用途 APK 尚未通过 Dashboard 生成，真机和在线模型验证也未完成；Android APK 构建须由用户在 Dashboard 发起。AI 输出只可成为通过严格 schema 校验的本地 DSL 草稿；设备 Bridge 请求、文件写入和脚本执行仍各自遵循独立授权与确认边界。
