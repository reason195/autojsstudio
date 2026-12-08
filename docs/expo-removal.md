# 是否必须依赖 Expo？

不是硬性依赖，但当前项目深度使用了 Expo 生态。本仓库保留 Expo SDK 58，先完成功能与包名调整；如后续决定去掉 Expo，可参考本文的迁移路径与工作量评估。

## 当前依赖 Expo 的部分

- `expo-router`：文件式路由、`app/` 目录、深链入口。
- `expo-secure-store`：AI API Key 的系统安全存储。
- `expo-constants` / `expo-linking`：运行时配置与深链。
- `expo-status-bar`、`expo-splash-screen`、`expo-haptics`、`expo-symbols` 等 UI/系统能力。
- `expo prebuild` / EAS 或 CI 的 Android 构建流程，以及 `app.config.ts` 的 config plugins。

## 可行的迁移路径

1. **bare React Native（工作量中等偏大）**
   - 用 React Navigation 替换 `expo-router`，把 `app/(tabs)/index.tsx` 拆成屏幕与导航容器。
   - 用 `react-native-keychain` 替换 `expo-secure-store`。
   - 用 `@react-native-community/netinfo`、`react-native-splash-screen` 等替换对应 Expo 模块。
   - 用 React Native CLI + Gradle 管理 Android 工程；`app.config.ts` 的配置迁移到 `build.gradle` 和 `AndroidManifest.xml`。
   - 需要重新验证 Metro、Hermes、Reanimated、NativeWind 以及 Android 签名构建。

2. **原生 Android（Kotlin/Compose，工作量最大）**
   - 相当于重写 UI 与状态层；MCP 客户端、代码生成、诊断逻辑可以按 Kotlin 重写或通过 JS 引擎复用。
   - 能获得真正的无障碍服务、悬浮窗、SAF、屏幕拾取等能力，但这些本来就不在 Expo 层实现。

## 本轮结论

保留 Expo 不阻碍本轮功能：包名、MCP 自动连接、免确认调用、ProxyPin 面板、模型选择都可以在 Expo 内完成。若后续必须去掉 Expo，建议先迁移到 bare React Native，再评估原生能力；不要直接在现有 Expo 工程里删除依赖，否则路由、密钥存储和 Android 构建会同时失效。
