# AutoJs6 Mobile Studio

面向 AutoJs6 自动化流程的移动端编排与诊断工作台。项目提供积木式流程数据模型、AutoJs6 JavaScript 代码预览、静态诊断、用户自带密钥（BYOK）的 AI 积木改写，以及自动连接用户自建 MCP Bridge 的工具发现与直接调用界面；同时内置 ProxyPin 抓包 MCP 工作台。

> **重要边界：**本仓库是 Expo SDK 58 / React Native 原型，用于验证积木编排、AutoJs6 代码预览、静态诊断、BYOK AI 与 MCP 客户端界面。它不包含 AutoJs6/Rhino 引擎或设备端 MCP Bridge 服务端；源码、静态检查结果和 CI 工件均不等同于 AutoJs6/Rhino 真机运行验证。Android 安装包构建与 Google Play 发布是彼此不同的流程，详见下文。

- GitHub：<https://github.com/reason195/autojsstudio>
- Android 包名：`autojs6.mobile.studio.expo`
- 当前应用版本：`1.0.0`
- 应用 scheme：`autojs6studioexpo`
- Android `versionCode`：默认 `1`；可通过 `ANDROID_VERSION_CODE` 覆盖
- Android 最低 SDK：24
- 配置的 ABI：`armeabi-v7a`、`arm64-v8a`

## 功能与当前边界

### 当前代码提供

- 移动端/桌面响应式 Studio 工作台（Obsidian × Acid Lime 暗黑设计令牌 + Feather 矢量图标）、本地项目库（AsyncStorage 持久化 + 轮转备份恢复）、类型化积木编辑器（Undo/Redo 历史栈、行内快捷插入、嵌套槽位）与带行号映射的 AutoJs6 JavaScript 预览。
- AutoJs6 脚本生成器（含 `blockRanges` 行号映射）与有边界的静态诊断。诊断使用 Acorn AST 和 `eslint-scope`，支持源码行上下文、定位对应积木及带诊断交给 AI 修复；它不是 Rhino 引擎解析、完整 JavaScript 类型检查或设备运行结果。
- 原生 Android/iOS 端的 BYOK AI 服务配置。API Key 使用 Expo SecureStore 保存；AI 改写请求由客户端直连用户配置的 OpenAI 兼容服务，返回内容须通过受限 JSON/Block schema 校验，改写直出应用并展示非阻塞 Diff 摘要卡与一键撤销。用户选择的云端模型服务会收到提示词和当前积木草稿，并可能按其服务条款计费。网页端不将 API Key 降级写入普通持久化存储，因此网页环境不能持久保存该密钥配置。
- **AI 设备助手（多轮对话 + 自动执行 MCP 工具）**：连接 MCP Bridge 后，AI 读取 `tools/list` 的工具定义，支持多轮上下文追问，按 OpenAI `tool_calls` 自动执行工具并把结果回传给模型继续推理。默认自动执行，不逐次弹窗确认，可调用 `ui_click`、`ui_set_text`、`script_run`、`files_delete` 等工具；界面提供高风险提示、执行开关、停止按钮和完整调用日志。首次 `tools/call` 可能需要在目标手机上确认 MCP 配对，仅 Bearer token 不能绕过。
- MCP Streamable HTTP **客户端**：支持自动连接、最近 Bridge 地址历史（仅保存规范化 URL，严禁持久化 Bearer token）、`tools/list` 发现、Schema 驱动参数表单与 JSON 双模式切换，以及从代码预览区一键直推脚本到设备执行。运行/写入类工具会校验脚本正文和目标路径，缺失时禁止调用；手动设备面板直接发送请求，不逐次弹窗确认。
- ProxyPin 抓包 MCP 工作台：支持代理状态、实时流量、正文搜索、历史会话、详情查看、重放、导出 cURL/fetch/Python，以及直出带敏感头自动脱敏的 AutoJs6 (Rhino) `http.request` 代码片段与跨端一键复制。
- 纯客户端应用，不包含项目后端；AI 改写和 MCP 调用都由客户端直连用户配置的服务。

### 尚未实现或未验证

- 本仓库是 Expo/React Native 原型，不包含 AutoJs6/Rhino 运行时、MCP Bridge 服务端、Android 无障碍服务、悬浮窗、屏幕拾取、SAF 文件访问或设备端 OCR/YOLO 服务。
- MCP 客户端只有在用户自行部署并配置可访问的 Bridge endpoint 后，才可能与真实设备工具交互；连接、工具发现和代码预览本身不会执行工具；工具调用默认直接发送，结果以 Bridge 返回为准。
- 静态诊断与 mock 测试不代表 Rhino 兼容性、插件可用性或真机执行已经通过。
- 个人用途 APK 尚未通过 Expo Dashboard 构建；Google Play 上传证书尚待在 Play Console 登记，签名 AAB 尚未生成、上传或发布。

Rhino 测试计划见 [`docs/rhino-compatibility-test-plan.md`](docs/rhino-compatibility-test-plan.md)。

## 本次变更（2026-12-09 Studio 全面升级）

- **架构与工程底座收口**：移除零引用的重型 Expo 依赖与未使用的 NativeWind/Tailwind 样板，改为单一 `StyleSheet` + `constants/studio-theme.ts` 设计系统；新增 `lib/shared/guards.ts`、`lib/autojs/openai-client.ts`、`hooks/use-project-library.ts`，收敛 Block DSL 单一事实来源，修复异步竞态/过期闭包/跨设备插件污染，升级项目库备份为“上一有效版本轮转快照”。
- **Studio 级 UI 焕新**：统一 Obsidian × Acid Lime 暗黑材质、可读排版比例尺（消灭 8–10px 蚂蚁字）、`@expo/vector-icons/Feather` 线性矢量图标与 5 个原子组件（`StudioCard`、`StudioButton`、`StatusBadge`、`SheetModal`、`ToastBanner`）；支持移动端紧凑单列与宽屏（`>= 900px`）左侧导航 + 双栏实时预览。
- **端到端 DX 闭环**：新增代码行号映射（`generateCodeWithMap`）与积木/代码/诊断联动定位；支持从代码预览区一键推流到已连接的 MCP Bridge 运行脚本；积木编辑器支持 20 步内存 Undo/Redo、行内插入与高频快捷芯片；AI 改写直出后展示非阻塞 Diff 摘要卡，AI 设备助手支持多轮追问；MCP 工具支持 Schema 驱动表单 + JSON 切换及无 Token 地址历史；ProxyPin 抓包支持直出脱敏 AutoJs6 `http.request` 代码与 `expo-clipboard` 跨端复制。

## 历史变更（2026-12-08）

- 参考工程使用独立标识 `autojs6.mobile.studio.expo`，应用 scheme 为 `autojs6studioexpo`，可与原生应用同机共存。
- 移除 Manus 模板运行时、OAuth 回调页与“不需要 Manus 账号”等无用文案；AI 配置只描述本机密钥与请求去向。
- 打开 App 后自动连接默认 MCP Bridge，自动 `tools/list` 与 `device_info`；工具发现、工具调用、脚本执行、AI 改写应用、项目/配置删除均不再逐次确认。
- 设备页新增插件状态刷新；连接后自动读取设备信息。插件仍显示“未知”通常表示 Bridge 没有返回该插件字段，而不是连接失败。
- 移除未使用的 Express/tRPC/Drizzle 模板后端、OAuth 客户端、主题调试页、Expo 模板组件及相关依赖，应用改为纯客户端；QA/构建脚本移至 `scripts/qa/`。
- 新增模型选择：AI 设置可从 `/models` 拉取模型列表，AI 设备助手可切换已保存服务与模型。
- 新增 ProxyPin 抓包面板：代理状态、实时流量、搜索、历史会话、详情、重放、导出 cURL、生成代码等，按 ProxyPin 官方 MCP 工具名调用。
- 依赖说明：Expo 不是硬性要求，但当前路由、安全存储和原生构建均建立在 Expo SDK 58 上；本轮保留 Expo，迁移方案见 [`docs/expo-removal.md`](docs/expo-removal.md)。

## ProxyPin MCP

在 ProxyPin 桌面端开启 MCP 服务后，默认监听 `http://127.0.0.1:9127/mcp`；Android 真机通过局域网地址访问时，请确认手机与 ProxyPin 主机互通。设备页识别到 9127 端口或 `get_proxy_status` 工具后会自动显示“抓包工作台”，可读取实时流量、历史会话、搜索正文、查看详情、重放与导出 cURL/代码。官方工具面与使用边界见 [`docs/proxypin-mcp.md`](docs/proxypin-mcp.md)。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 移动端（原型） | Expo SDK 58、React Native 0.88、React 19、Expo Router、TypeScript 6 |
| 样式与交互 | React Native StyleSheet（Obsidian × Acid Lime 令牌）、Feather 矢量图标、Gesture Handler、Reanimated |
| 校验与测试 | Zod、Vitest |
| Android 打包 | Expo prebuild / Gradle；GitHub Actions 使用 JDK 17 和 Android SDK |
| 包管理 | pnpm `9.12.0`（由 `package.json` 固定） |

## 项目结构

```text
app/                              # Expo Router 页面与导航
constants/studio-theme.ts         # 唯一暗黑设计令牌（色彩/排版/间距/语义色）
components/ui/                    # 原子 UI 组件（StudioCard/Button/Badge/SheetModal/Toast/Select）
components/studio/                # 工作台面板、积木编辑、AI 配置、MCP Bridge、AI 助手、ProxyPin
hooks/use-project-library.ts      # 项目库持久化、Undo/Redo 历史栈与并发安全 AI 改写
lib/shared/guards.ts              # 公共类型守卫
lib/autojs/                       # Project/Block SSOT、代码生成与行号映射、诊断、BYOK OpenAI 客户端、MCP agent
lib/mcp/                          # Streamable HTTP 客户端、一键运行/Schema 表单助手、地址历史、设备信息、ProxyPin
lib/studio/                       # 项目存储、积木操作、Diff 状态、脚本导出与跨端剪贴板
lib/dev/                          # 本机开发测试 MCP/AI 配置（仅 __DEV__ 加载，local JSON 不入库）
scripts/                          # 环境加载、Android Expo config plugin 等
.github/workflows/ci.yml          # 检查、测试、Web 构建及 CI 测试 APK
.github/workflows/android-play-aab.yml # 手动签名 Play AAB 构建
docs/                             # Android 发布说明、MCP 协议与测试计划
tests/                            # 单元测试与 mock 协议测试
```

## 开发环境

### 必需工具

- Node.js 22（CI 使用 Node.js 22）。
- pnpm `9.12.0`。可通过 Corepack 启用 pnpm；若系统未提供 Corepack，请安装与仓库 `packageManager` 字段相同的 pnpm 版本。
- Git。

若要在本机执行 Android 原生 prebuild/Gradle 构建，还需 JDK 17 和 Android SDK。日常界面开发可先使用项目配置的 Expo Web 预览；个人 APK 与 Play AAB 的推荐打包步骤分别见后文。

### 获取代码并安装依赖

```bash
git clone https://github.com/reason195/autojsstudio.git
cd autojsstudio
corepack enable
pnpm install --frozen-lockfile
```

如本机没有 Corepack，可直接安装 pnpm `9.12.0` 后执行最后一条安装命令。使用 `--frozen-lockfile` 可确保安装结果与提交的锁文件一致。

### 启动开发服务

启动 Expo Web/Metro 预览（默认端口 8081）：

```bash
pnpm dev
```

若要通过 Android 模拟器启动 Expo 开发流程，可执行：

```bash
pnpm android
```

该命令需要本机 Android 开发环境及已启动的模拟器或可用设备。`pnpm dev:metro` 启动的是 Web 预览，不等同于生成 Android APK。

### 环境变量与密钥

Expo 配置会先读取系统环境变量，再读取项目根目录 `.env` 中尚未设置的变量；仓库不提供含真实凭证的 `.env` 文件。

以下规则适用于本地开发、CI 和部署：

- 不提交 `.env`、数据库凭证、OAuth/JWT 密钥、Keystore、密码或用户 API Key；不要把秘密写进 README、源码、构建参数或日志。
- 所有 `EXPO_PUBLIC_*` 值都应视为可能被打包进客户端的公开信息。服务端凭证只能放在受保护的服务端环境变量或 CI/GitHub Environment secrets 中。
- BYOK API Key 是用户在移动应用中设置并保存在设备安全存储里的凭证，不应复制到项目环境变量或提交到仓库。发送给所选 AI 服务时，服务商会处理请求内容。
- MCP bearer token 由 Bridge 面板用于用户当前会话的请求，不应写入示例配置或仓库；只连接自己信任的 Bridge endpoint，并逐项审核工具调用。

### 本机测试 MCP/AI 配置（不入库）

测试构建可以预置 MCP Bridge 与 OpenAI 兼容服务，减少在真机上重复填写。配置放在 `lib/dev/test-providers.local.json`（已加入 `.gitignore`），格式参考 `lib/dev/test-providers.local.example.json`：

```json
{
  "autoExecuteTools": true,
  "mcp": [
    {
      "id": "oneplus-autojs",
      "name": "OnePlus 12 · AutoJs6",
      "endpoint": "http://192.168.1.6:9637/mcp",
      "token": "…",
      "mode": "legacy",
      "default": true
    }
  ],
  "ai": [
    {
      "id": "local-glm",
      "name": "本地 GLM-5.4",
      "provider": "local-openai-compatible",
      "baseUrl": "http://192.168.1.12:3425/v1",
      "model": "zcode/GLM-5.4",
      "apiKey": "…",
      "default": true
    }
  ]
}
```

- `pnpm install` 在文件缺失时通过 `scripts/ensure-test-providers.mjs` 生成空模板；仓库只提交 example，不提交真实 token/key。
- 移动端首次启动时，如果 SecureStore 中尚无 AI 服务，会按 `ai` 数组写入配置，并把 `default: true` 设为默认；已有配置不会被覆盖。
- 设备页显示 `mcp` 数组的 Bridge 预设，默认选中 `default: true` 的一项。
- 这些 token/key 会随 JS bundle 进入测试 APK；不要公开分发测试 APK，也不要把本地 JSON 提交到 git。
- 测试构建在 `app.config.ts` 的 `expo-build-properties` 中开启 `usesCleartextTraffic: true`，用于连接局域网 HTTP Bridge/模型服务；生产构建应移除该开关或改用受限的 network security config。
- OnePlus 12 AutoJs6 MCP 首次 `tools/call` 需要在目标手机上确认配对；仅提供 token 不会跳过配对。

## 检查、测试与构建

```bash
pnpm check      # TypeScript 类型检查（不写入构建产物）
pnpm lint       # Expo ESLint
pnpm test       # Vitest 单元测试
```

CI 中还会执行 Expo Web 静态导出：

```bash
pnpm exec expo export --platform web --output-dir expo-web-build
```

截至本 README 编写时，最近一次本地验证（2026-12-09）中 `pnpm check`、`pnpm lint`（0 error、2 warning）、`pnpm test`（9 个测试文件、62 项通过、0 项跳过）均通过。Expo Android prebuild 也曾验证 `versionCode` 和签名插件输出。验证结果不替代真机、Rhino 或 Play Console 发布验证。

## GitHub Actions CI

工作流：[`ci.yml`](.github/workflows/ci.yml)。

- 在向 `main` 推送、面向 `main` 的 Pull Request 和手动触发时运行。
- 使用 Node.js 22、pnpm 9.12.0 和冻结锁文件安装依赖。
- 顺序执行类型检查、lint、Vitest 及 Expo Web 静态导出。
- 验证通过后构建一个 Android release-variant **测试 APK**，作为 GitHub Actions artifact 保存 7 天。
- 该 APK artifact 用于 CI 验证，不能视作 Google Play 发布包或已完成正式发布签名的个人分发 APK。CI 工作流不会自动上传 Play Console。

查看 GitHub 仓库的 **Actions → CI → 对应运行 → Artifacts** 下载测试 artifact。

## Android APK：个人用途构建

个人用途 APK 通过 Expo Dashboard 的 **Android APK (Personal Use)** 构建流程生成，而不是通过 `pnpm build` 或上述 CI 测试 APK 代替。

1. 在已连接的 Expo 项目 Dashboard 中选择 Android 平台与 **APK (Personal Use)** 构建类型。
2. 发起构建并等待 Dashboard 报告完成。
3. 从该次构建结果下载 APK，再按 Android 系统提示安装；首次侧载时需由设备用户授权对应来源安装应用。
4. 安装、启动及设备能力应在目标 Android 设备上单独验证。此流程是个人用途分发，不代表已通过 Play Console 审核。

本仓库当前没有已构建 APK 工件。后续如变更 Android 原生依赖或配置，应重新执行原生构建并在实际设备上验证。

## Google Play：签名 AAB 构建与发布

### 签名模型和 CI 配置

Play 发布工作流为 [`android-play-aab.yml`](.github/workflows/android-play-aab.yml)，详细操作见 [`docs/android-play-release.md`](docs/android-play-release.md)。它使用 **upload key** 为 Android App Bundle 签名；启用 Play App Signing 后，由 Google 管理面向用户分发的 app-signing key。不要把 Google 管理的 app-signing 私钥放入 CI。

GitHub 仓库已准备名为 `android-production` 的 Environment，仅允许 `main` 分支使用，并配置以下四个 Environment secrets（只说明变量名，不要把值放进文档或提交）：

- `ANDROID_UPLOAD_KEYSTORE_BASE64`
- `ANDROID_UPLOAD_KEYSTORE_PASSWORD`
- `ANDROID_UPLOAD_KEY_ALIAS`
- `ANDROID_UPLOAD_KEY_PASSWORD`

本项目为新应用准备了 RSA-2048、JKS 格式的 upload key，alias 为 `autojsstudio-upload`。私钥文件和凭证备份必须保存在仓库之外的安全位置。Base64 只是编码，不是加密；不要把 keystore、密码或 secrets 备份提交至 GitHub。

### 手动生成签名 AAB

该工作流只支持从 GitHub Actions 手动触发，且只会在 `main` 分支构建：

1. 先在 Play Console 创建应用，并登记本项目 upload key 对应的公开 PEM 证书。**当前仍待完成证书登记；在登记完成前，不要假定 AAB 可直接上传。**
2. 确认最新代码已在 `main`，打开 GitHub 仓库 **Actions → Android Play AAB → Run workflow**。
3. 选择 `main`，填写 `version_code`。它必须是正整数，并高于该 Play 应用此前上传过的所有 `versionCode`。新应用第一次构建可从 `1` 开始；已有应用每次更新都要递增。
4. 运行成功后，从该次 Actions run 的 **Artifacts** 下载 `autojsstudio-play-aab-...`。artifact 保留 7 天，请及时安全下载。
5. 在 Play Console 中手动上传 AAB，完成商店资料、测试轨道、审核和发布操作。工作流**只构建并保存 AAB，不会自动上传或发布**。

该工作流通过 `ANDROID_VERSION_CODE` 将输入传给 Expo 配置；配置会拒绝非正整数或超出 JavaScript 安全整数范围的值。普通 CI 不接触 Play 签名 secrets。

### 版本更新规则

- `app.config.ts` 中 `version` 是应用可见版本，目前为 `1.0.0`。
- Android `versionCode` 默认是 `1`；发布更新时应显式提供一个高于 Play Console 已用最大值的整数。
- 更新已安装 APK/AAB 时必须保持 Android 包名 `autojs6.mobile.studio.expo` 不变，并使用与该应用匹配的 upload key。若丢失或需要重置上传密钥，应按 Play Console 的 upload-key reset 流程处理，不要自行换 key 后直接上传。

## 常见命令速查

| 命令 | 用途 | 不代表什么 |
| --- | --- | --- |
| `pnpm dev` | 启动 Expo Web/Metro 预览 | 不会生成 APK/AAB |
| `pnpm check` | TypeScript 类型检查 | 不会运行 Rhino 脚本 |
| `pnpm lint` | 代码风格与静态规则 | 不等同于测试或设备验证 |
| `pnpm test` | Vitest 单元/mock 测试 | 不证明真实 Bridge/设备功能可用 |
| `pnpm android` | 启动 Expo Android 开发流程 | 不是 Play 签名发布包 |
| GitHub `Android Play AAB` | 手动构建签名 AAB artifact | 不会自动上传或发布至 Google Play |

## 相关文档

- [Play AAB 发布与签名说明](docs/android-play-release.md)
- [AutoJs6 6.8+ / Rhino 兼容测试计划](docs/rhino-compatibility-test-plan.md)
- [MCP 协议实现说明](docs/mcp-protocol-notes.md)
- [项目实施计划与架构边界](plan.md)
- [当前开发待办](TODO.md)
