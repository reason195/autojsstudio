# AutoJs6 Mobile Studio — 实施与设计计划

## 蓝图与技术边界

保留 WebDev Mobile 固定模板：Expo Router / React Native / TypeScript / NativeWind，8081 Preview 与 3000 Express/tRPC API。本项目不是 Kotlin/Jetpack Compose Android 工程；交付为可交互的 Expo 手机工作台原型，不得宣称为已可编译 Kotlin APK。SAF、Android 悬浮窗、屏幕拾取和设备端 AutoJs6 安装/运行时仍须 Android 原生工程或用户部署并授权的 Bridge 才能提供。

## 实施架构

- `app/`：Expo Router 屏幕与导航；单一竖屏工作台承载 AI 描述、Blocks/代码预览、诊断与设备状态。
- `app/(tabs)/index.tsx`：工作台及面向手机的本地交互；固定路由与模板结构不变。
- `lib/autojs/`：`models.ts` 定义 Project / Block / DevicePlugins；`codegen.ts` 把受限 Block DSL 转为 AutoJs6 6.8+ JavaScript；`diagnose.ts` 使用 Acorn AST 与 eslint-scope 提供有边界的作用域、未解析标识符、循环控制流、不可达语句及图像资源生命周期线索；它不等于 Rhino parser/类型检查或实际运行验证。
- `lib/studio/`：固定示例流程与界面状态；AI 改写成功后才替换当前 Project，失败时保留原内容。
- `server/autojs/`：受保护 tRPC 改写端点。在服务端从当前模型目录确认所选模型可用后调用 Manus 内置 LLM；将普通 JSON 文本解析为严格 Zod schema 的 Block DSL。模型输出是非可信数据：拒绝 `rawJs`、未支持块/字段、不安全表达式、重复 ID、过大或过深结构；AI 没有 MCP tools 权限。
- `lib/mcp/`：客户端 Streamable HTTP。首选 `2026-07-28` 无状态请求；按现代协议错误选择服务端声明的共同版本；对现代请求返回非现代 4xx 的 endpoint 通过 legacy `2025-11-25` initialize/session 流程兼容。处理 JSON/SSE 响应、超时、错误、协议 metadata、标准 HTTP 镜像头及 MCP 工具 schema 中的 `x-mcp-header` 参数镜像。
- `components/studio/McpBridgePanel.tsx`：Bridge endpoint 和可选 bearer token 输入、连接与 `tools/list` 发现、工具参数编辑、确认与结果界面。token 仅保存在组件内存，不持久化、不发送至项目服务端或 LLM。
- `docs/native-blueprint.md`：后续 Android/KMP 工程目录、依赖建议和原生桥接边界；不是当前 Gradle 工程。
- `tests/`：覆盖代码生成/诊断、AI Block schema 和表达式 allowlist、MCP 请求/版本/SSE 行为，以及用户确认前不触发 `tools/call`。

数据模型仍支持 `Project.root/modules` 与 `Block.body/else/catch`；生成器可能支持 `rawJs` 供手动编辑用途，但 AI schema 必须排除 `rawJs`。代码生成和诊断均不等于 Rhino AST 校验或真机执行。

## AI 与设备桥接安全边界

用户明确提交提示后，服务端才运行一次模型改写。模型 ID 必须出现在当前项目 LLM 可用目录中；不依赖未确认的 JSON Schema 强制响应能力，而是解析文本 JSON 再严格校验。提示词把用户文本、项目内容当作数据，模型不得生成任意 JavaScript，也不接收 MCP 工具定义。AI 改写只产出 DSL 和预览代码，不连接 Bridge、不写设备、不运行脚本。界面在 AI 操作前说明调用将消耗项目的 AI allowance / paid WebDev balance。开发测试只使用 mock，不发在线 completion。

MCP 工具清单、输入 schema 和结果均为不可信数据。AI 不会自动发现或调用 MCP。手动连接或发现工具不会调用 `tools/call`。每次工具调用都必须先通过 UI 展示当前 Bridge 的完整 URL、工具名和完整参数 JSON，再由用户对该次调用单独确认；用户取消时不得发送请求。工具 schema 的 `x-mcp-header` 参数按当前规范镜像到 HTTP headers，并对非安全 ASCII 值使用 Base64 sentinel 格式。

运行/写入脚本的 MCP 工具（如服务器确实提供 `script_run_file`）须在单独确认界面额外突出显示完整脚本正文和目标文件路径；确认后才向用户配置的 Bridge 发请求。若 payload 无法证明目标路径和完整脚本文本已显示，不调用。AI 改写、预览、诊断、Bridge 连接或 `tools/list` 都不得运行脚本。当前客户端不能代替用户部署/授权的 Android Bridge、SAF、Intent 或 AutoJs6 服务。

## 设计

采用既定的深色精密仪器台。核心原则：手机单手优先；清晰区分预览/调用/执行状态；代码与积木相互对应；任何未接入原生能力都如实标注。炭黑蓝灰为底，AutoJs 荧光黄绿用于主要操作，青蓝用于设备/视觉信息，橙红仅表风险。布局采用竖向工作流叙事；积木编号/短色线作为签名元素，诊断用紧凑级别与边色。按钮均以显式用户动作触发；确认弹窗应可读完整参数和脚本，不靠默认选中或误触。动效克制（150–220ms），尊重减少动态效果。系统无衬线用于 UI，等宽字体用于脚本/参数。品牌定位：为 AutoJs6 作者服务的掌上编排与诊断台，可靠、利落、透明；口吻工程化且友好。Logo 使用简洁节点/脚本括号符号；品牌色 `#C6F36A`。

## 项目结构

```text
app/
  (tabs)/index.tsx               # 工作台、自然语言改写、预览与导航
components/studio/
  McpBridgePanel.tsx              # Bridge 配置、工具发现、逐次确认
lib/autojs/
  models.ts codegen.ts diagnose.ts # 数据模型、生成器、静态诊断
lib/mcp/
  client.ts                       # Streamable HTTP、版本协商、JSON/SSE
server/autojs/
  rewrite.ts                      # Zod 校验、受限 prompt、模型调用
server/routers.ts                 # 注册受保护 tRPC 路由
lib/studio/sample-project.ts      # 本地示例流程
docs/mcp-protocol-notes.md       # 官方协议实现依据
docs/native-blueprint.md          # 原生实现蓝图（非 Gradle 工程）
tests/                            # Vitest 单元与 mock 测试
```

## 当前阶段交付

本阶段实现服务端受保护 AI Block 改写端点与客户端 MCP Streamable HTTP Bridge 流程；确认前不触发任何工具调用，脚本执行需额外展示脚本和目标并对每次调用单独确认。由于用户尚未同意在线模型 completion 基准测试，开发验证应采用 mock；应用内用户主动使用时会消耗其项目 LLM 额度。真实 MCP 服务端、真机行为和 Kotlin APK 不包含在本阶段交付内，最终状态需按实际测试结果如实更新。
