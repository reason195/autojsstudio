# AutoJs6 Mobile Studio

面向 AutoJs6 自动化流程的移动端编排与诊断工作台原型。项目提供积木式流程数据模型、AutoJs6 JavaScript 代码预览、静态诊断、用户自带密钥（BYOK）的 AI 积木改写，以及连接用户自建 MCP Bridge 的工具发现与逐次确认界面。

> **重要边界：**当前仓库是 Expo SDK 58 / React Native 项目，不是 Kotlin/Jetpack Compose Android 工程，也不包含 AutoJs6 引擎或设备端 MCP Bridge 服务端。源码、静态检查结果和 CI 工件均不等同于 AutoJs6/Rhino 真机运行验证。Android 安装包构建与 Google Play 发布是彼此不同的流程，详见下文。

- GitHub：<https://github.com/reason195/autojsstudio>
- Android 包名：`space.manus.autojsstudio.t152489877797612`
- 当前应用版本：`1.0.0`
- Android `versionCode`：默认 `1`；可通过 `ANDROID_VERSION_CODE` 覆盖
- Android 最低 SDK：24
- 配置的 ABI：`armeabi-v7a`、`arm64-v8a`

## 功能与当前边界

### 当前代码提供

- 手机竖屏工作台、示例流程、Project/Block 数据模型和积木/代码预览。
- AutoJs6 脚本生成器与有边界的静态诊断。诊断使用 Acorn AST 和 `eslint-scope`；它不是 Rhino 引擎解析、完整 JavaScript 类型检查或设备运行结果。
- 原生 Android/iOS 端的 BYOK AI 服务配置。API Key 使用 Expo SecureStore 保存；AI 改写请求由客户端直连用户配置的 OpenAI 兼容服务，返回内容须通过受限 JSON/Block schema 校验。用户选择的云端模型服务会收到提示词和当前积木草稿，并可能按其服务条款计费。网页端不将 API Key 降级写入普通持久化存储，因此网页环境不能持久保存该密钥配置。
- MCP Streamable HTTP **客户端**：用户填写 Bridge endpoint，可发现工具、编辑参数，并在每一次 `tools/call` 前查看请求详情并单独确认。运行/写入类工具会突出显示脚本正文和目标路径；缺少这些信息时禁止调用。
- Express/tRPC API 服务，保留通用系统/认证等路由；AI 改写不经过项目后端。

### 尚未实现或未验证

- 本仓库不含原生 AutoJs6 Bridge server、AutoJs6 安装包/运行时、Android SAF 文件访问、无障碍服务、悬浮窗、屏幕拾取或设备端 OCR/YOLO 服务。
- MCP 客户端只有在用户自行部署并配置可访问的 Bridge endpoint 后，才可能与真实设备工具交互；连接、工具发现和代码预览本身不会执行工具。每次工具调用都必须经过该次用户确认。
- 静态诊断与 mock 测试不代表 Rhino 兼容性、插件可用性或真机执行已经通过。
- 个人用途 APK 尚未通过 Expo Dashboard 构建；Google Play 上传证书尚待在 Play Console 登记，签名 AAB 尚未生成、上传或发布。

后续原生工程方向见 [`docs/native-blueprint.md`](docs/native-blueprint.md)，Rhino 测试计划见 [`docs/rhino-compatibility-test-plan.md`](docs/rhino-compatibility-test-plan.md)。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 移动端 | Expo SDK 58、React Native 0.88、React 19、Expo Router、TypeScript 6 |
| 样式与交互 | NativeWind、React Native Gesture Handler、Reanimated |
| API 服务 | Node.js、Express、tRPC、Zod |
| 数据与测试 | Drizzle ORM、MySQL 驱动、Vitest |
| Android 打包 | Expo prebuild / Gradle；GitHub Actions 使用 JDK 17 和 Android SDK |
| 包管理 | pnpm `9.12.0`（由 `package.json` 固定） |

## 项目结构

```text
app/                              # Expo Router 页面与导航
components/studio/                # 工作台、AI 配置、MCP Bridge 面板
lib/autojs/                       # Project/Block、代码生成、诊断、AI schema 与 BYOK
lib/mcp/                          # MCP Streamable HTTP 客户端与确认逻辑
lib/studio/                       # 工作台状态与示例项目
server/                           # Express/tRPC 服务及通用路由
scripts/                          # 环境加载、Android Expo config plugin 等
.github/workflows/ci.yml          # 检查、测试、服务端/Web 构建及 CI 测试 APK
.github/workflows/android-play-aab.yml # 手动签名 Play AAB 构建
docs/                             # Android 发布说明、原生蓝图、测试计划等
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

在独立终端分别启动 API 服务和 Expo Web/Metro 预览：

```bash
# 终端 1：Express/tRPC API，默认监听 3000
pnpm dev:server

# 终端 2：Expo Web 预览，默认使用 8081
pnpm dev:metro
```

也提供 `pnpm dev` 便捷脚本，会并行启动以上两个进程；如使用 Manus 管理的移动端工作区，请按工作区的进程/预览配置分别管理 API 与 Metro 服务，不要再启动重复的合并进程。

若要通过 Android 模拟器启动 Expo 开发流程，可执行：

```bash
pnpm android
```

该命令需要本机 Android 开发环境及已启动的模拟器或可用设备。`pnpm dev:metro` 启动的是 Web 预览，不等同于生成 Android APK。

### 环境变量与密钥

Expo 配置会先读取系统环境变量，再读取项目根目录 `.env` 中尚未设置的变量；`scripts/load-env.js` 还会把 Manus 平台变量映射到对应的 Expo 公共配置字段。仓库不提供含真实凭证的 `.env` 文件。若需在本地连接 API，请按实际部署设置 `EXPO_PUBLIC_API_BASE_URL`；它会进入客户端运行时配置，应只放公开的服务 URL，**不得**放密码、API Key 或其他秘密。

以下规则适用于本地开发、CI 和部署：

- 不提交 `.env`、数据库凭证、OAuth/JWT 密钥、Keystore、密码或用户 API Key；不要把秘密写进 README、源码、构建参数或日志。
- 所有 `EXPO_PUBLIC_*` 值都应视为可能被打包进客户端的公开信息。服务端凭证只能放在受保护的服务端环境变量或 CI/GitHub Environment secrets 中。
- BYOK API Key 是用户在原生应用中设置并保存在设备安全存储里的凭证，不应复制到项目环境变量或提交到仓库。发送给所选 AI 服务时，服务商会处理请求内容。
- MCP bearer token 由 Bridge 面板用于用户当前会话的请求，不应写入示例配置或仓库；只连接自己信任的 Bridge endpoint，并逐项审核工具调用。
- `pnpm db:push` 会生成并执行数据库迁移。仅在已经配置正确数据库、审阅变更并确认目标环境后运行，不要对生产/共享数据库盲目执行。

## 检查、测试与构建

```bash
pnpm check      # TypeScript 类型检查（不写入构建产物）
pnpm lint       # Expo ESLint
pnpm test       # Vitest 单元测试
pnpm build      # 将 Express/tRPC 服务打包到 dist/；不是 APK 构建
```

CI 中还会执行 Expo Web 静态导出：

```bash
pnpm exec expo export --platform web --output-dir expo-web-build
```

截至本 README 编写时，最近一次本地验证中 `pnpm check`、`pnpm lint`、`pnpm test` 均通过；测试为 61 项通过、1 项跳过。Expo Android prebuild 也曾验证 `versionCode` 和签名插件输出。验证结果不替代真机、Rhino 或 Play Console 发布验证。

### API 服务构建与运行

`pnpm build` 只打包 `server/_core/index.ts`，输出 `dist/index.js`；`pnpm start` 以生产模式运行该 API 服务。服务默认监听 `PORT=3000`，可由环境变量覆盖，并提供 `/api/health` 健康检查和 `/api/trpc` tRPC 路由。它不是移动应用安装包，也不会自动部署到云主机。

在 Manus 托管工作区中，使用该项目对应的托管部署/预览配置。若自行托管 API，还必须为后端实际使用的 OAuth、数据库及其他服务配置等价的服务端环境变量，并在可信 HTTPS 入口后部署；这些外部依赖并不会由 `pnpm build` 自动创建。Expo Web 静态导出也不会自动发布到静态托管平台。

## GitHub Actions CI

工作流：[`ci.yml`](.github/workflows/ci.yml)。

- 在向 `main` 推送、面向 `main` 的 Pull Request 和手动触发时运行。
- 使用 Node.js 22、pnpm 9.12.0 和冻结锁文件安装依赖。
- 顺序执行类型检查、lint、Vitest、API 服务构建及 Expo Web 静态导出。
- 验证通过后构建一个 Android release-variant **测试 APK**，作为 GitHub Actions artifact 保存 7 天。
- 该 APK artifact 用于 CI 验证，不能视作 Google Play 发布包或已完成正式发布签名的个人分发 APK。CI 工作流不会自动上传 Play Console。

查看 GitHub 仓库的 **Actions → CI → 对应运行 → Artifacts** 下载测试 artifact。

## Android APK：个人用途构建

个人用途 APK 通过 Expo Dashboard 的 **Android APK (Personal Use)** 构建流程生成，而不是通过 `pnpm build` 或上述 CI 测试 APK 代替。

1. 在已连接的 Expo/Manus 项目 Dashboard 中选择 Android 平台与 **APK (Personal Use)** 构建类型。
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
- 更新已安装 APK/AAB 时必须保持 Android 包名 `space.manus.autojsstudio.t152489877797612` 不变，并使用与该应用匹配的 upload key。若丢失或需要重置上传密钥，应按 Play Console 的 upload-key reset 流程处理，不要自行换 key 后直接上传。

## 常见命令速查

| 命令 | 用途 | 不代表什么 |
| --- | --- | --- |
| `pnpm dev` | 并行启动本地 API 与 Expo Web/Metro | 不会生成 APK/AAB |
| `pnpm check` | TypeScript 类型检查 | 不会运行 Rhino 脚本 |
| `pnpm lint` | 代码风格与静态规则 | 不等同于测试或设备验证 |
| `pnpm test` | Vitest 单元/mock 测试 | 不证明真实 Bridge/设备功能可用 |
| `pnpm build` | 打包 Express/tRPC 服务到 `dist/` | 不是 Android 构建 |
| `pnpm android` | 启动 Expo Android 开发流程 | 不是 Play 签名发布包 |
| GitHub `Android Play AAB` | 手动构建签名 AAB artifact | 不会自动上传或发布至 Google Play |

## 相关文档

- [Play AAB 发布与签名说明](docs/android-play-release.md)
- [原生 Android/Kotlin 实现蓝图](docs/native-blueprint.md)
- [AutoJs6 6.8+ / Rhino 兼容测试计划](docs/rhino-compatibility-test-plan.md)
- [MCP 协议实现说明](docs/mcp-protocol-notes.md)
- [项目实施计划与架构边界](plan.md)
- [当前开发待办](TODO.md)
