# AutoJs6 Mobile Studio — 实施与设计计划

## 蓝图与技术边界

以已确认的 Mobile Dev 蓝图为准，保留 Expo Router / React Native / TypeScript / NativeWind 固定模板和 8081/3000 两个运行端口。本项目不是 Kotlin/Jetpack Compose Android 工程：需求里明确的 Kotlin Multiplatform、Room/DataStore、Rhino 原生运行、AutoJs6 MCP、SAF、悬浮窗/屏幕拾取与设备执行均无法由浏览器/Expo 预览直接兑现。实现为可交互、面向竖屏手机的 Expo 工作台原型；将 AutoJs6 核心语义以纯 TypeScript 模型、代码生成器和诊断器实现，并在界面中明确连接/执行/LLM 的真实状态与原生接入边界，不伪装为真机能力。另提供面向后续原生项目的目录草案和版本目录依赖示例，不能作为已可编译的 Gradle 工程宣称。

## 实施架构

- `app/`：Expo Router 屏幕与导航；以单一主工作台承载 AI 描述、Blocks/代码切换、诊断和设备状态，避免桌面式多列布局。
- `app/(tabs)/index.tsx`：当前原型的工作台界面与局部展示组件；固定 Expo 路由和模板目录不变。
- `lib/autojs/`：`models.ts` 定义 Project / Block / DevicePlugins；`codegen.ts` 由 Block DSL 生成 AutoJs6 6.8+ JavaScript；`diagnose.ts` 扫描已知语法、插件依赖、循环与图片资源风险；纯函数便于测试与后续替换为共享/Kotlin 实现。
- `lib/studio/`：示例项目、UI 状态与本地演示交互；不调用虚构后端。自然语言操作以清晰标注的模板化演示为主。
- `docs/native-blueprint.md`：列出目标 Kotlin/KMP 目录树、版本目录候选及桥接模块边界，明确这不是当前 Expo starter 的实际 Gradle 工程。
- `tests/`：针对代码生成和诊断核心的单元测试。

数据模型覆盖 Project 的 root/modules 与 Block 的 body/else/catch 槽；生成器覆盖常见设备、无障碍、视觉、分支/循环、异常及 rawJs 块，保证严格模式下不重赋值 `const`，不输出 Auto.js 4.1 旧 API。诊断器对调用方提供插件状态，报告 ERROR/WARN、位置和修复建议，避免用正则结果假装完整 AST/类型系统。

## 设计

无外部视觉参考，随机抽样尾部备选：暖白编辑器台（0.06）、霓虹街机（0.03）、深色精密仪器台（0.02）；采用深色精密仪器台。

- **Design Movement**：移动端工程监控台，借鉴精密仪器面板与代码编辑器，而非传统后台仪表盘。
- **Core Principles**：单手优先；关键状态先于次级工具；代码/积木始终成对；每个原生未接入能力都如实标注。
- **Color Philosophy**：炭黑蓝灰作为安静工作底色；AutoJs 标志性荧光黄绿用于主要操作和可运行状态；青蓝用于设备/视觉能力；橙红只表达诊断风险。
- **Layout Paradigm**：竖向可滚动的工作流叙事；顶端连接状态、中央当前任务、其后积木/脚本与诊断，底部固定的四项导航/主要动作；不采用宽屏多栏仪表盘。
- **Signature Elements**：带微弱网格/刻度的项目标题区；左侧编号与短色线构成的流程积木；诊断级别用紧凑图标+边色，不靠大面积彩色卡片。
- **Interaction Philosophy**：一个主任务输入框、一键生成示例脚本、Blocks/Code 轻切换、诊断项可读可定位；演示操作给即时状态反馈，但不会声称已在真实设备运行。
- **Animation**：轻量淡入/状态点过渡（约 150–220ms）；不做循环闪烁、弹跳或影响代码阅读的动效；尊重减少动态效果。
- **Typography System**：系统无衬线用于界面（标题中等偏粗，正文清楚、行距舒适）；代码使用等宽字体；状态徽标和块编号采用紧凑字重，正文与代码区分层级。
- **Brand Essence**：为 AutoJs6 脚本作者打造的掌上编排与诊断台；可靠、利落、透明。
- **Brand Voice**：短句、命令式、工程化而友好；示例：“先把动作搭出来，再检查边界。”、“设备尚未连接，当前只预览生成结果。”
- **Wordmark & Logo**：自绘抽象“节点/脚本括号”符号，使用简洁图形而不依赖生成文字；方形 Android 图标不烘焙圆角。
- **Signature Brand Color**：AutoJs Lime `#C6F36A`。

## 项目结构

```text
app/
  _layout.tsx              # Expo Router 根布局
  (tabs)/
    _layout.tsx            # 自定义底部导航布局
    index.tsx              # 工作台、流程/脚本预览、诊断与设备边界提示
lib/autojs/
  models.ts                # Project / Block / DevicePlugins 数据模型
  codegen.ts               # AutoJs6 6.8+ JavaScript 生成
  diagnose.ts              # 静态规则诊断
lib/studio/                # 示例项目与演示状态
  sample-project.ts        # 默认流程
docs/native-blueprint.md   # Kotlin 目录树与版本依赖草案（非当前 Gradle 工程）
tests/                     # 生成器/诊断测试
assets/images/             # Expo starter 的原生图标资源
```

## 当前范围交付

先实现蓝图批准的主工作台（自然语言提示、Block/代码双视图、插件与连接状态、拾取器入口、静态诊断）以及可复用的 AutoJs6 TypeScript 核心。展示自包含示例流程；未配置模型、MCP Bridge、原生悬浮窗或真机连接时，给出模拟/未连接标识。用户后续可以据 `docs/native-blueprint.md` 把核心移植到原生 Kotlin/KMP 项目并接入 AutoJs6。
