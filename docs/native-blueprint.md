# 原生 Android/KMP 工程草案（非当前 Expo 工程）

当前 WebDev 项目实际运行于 Expo Router / React Native / TypeScript。下述内容是按需求整理的后续 Kotlin 实施蓝图，目标范围标注 AutoJs6 v6.8.0/v6.8.1 与 Rhino 2.0.0+；这不代表 TypeScript 原型已通过这些设备版本的运行时验证。示例依赖版本使用 AutoJs6 项目公开版本目录中的现行 AndroidX 基线作参考；Compose/Kotlin/AGP/KSP 组合必须在新 Android 工程中按同一版本矩阵复核，不能直接视为已验证可编译工程。

## 建议目录

```text
autojs6-mobile-studio/
  settings.gradle.kts
  build.gradle.kts
  gradle/libs.versions.toml
  app/build.gradle.kts
  app/src/main/AndroidManifest.xml
  app/src/main/java/com/example/autojsstudio/
    MainActivity.kt
    app/StudioApp.kt
    core/model/Project.kt
    core/model/Block.kt
    core/model/DevicePlugins.kt
    core/codegen/CodeGen.kt
    core/diagnose/Diagnose.kt
    core/serialization/BlockSerializers.kt
    data/local/ProjectDatabase.kt
    data/local/ProjectDao.kt
    data/preferences/StudioPreferences.kt
    data/mcp/McpClient.kt
    data/mcp/McpTransport.kt
    data/workspace/SafWorkspace.kt
    data/ai/PromptBuilder.kt
    feature/assistant/AssistantScreen.kt
    feature/editor/BlockEditorScreen.kt
    feature/editor/CodeEditorScreen.kt
    feature/device/DeviceStatusScreen.kt
    feature/picker/PickerEntryScreen.kt
    feature/diagnostics/DiagnosticsPanel.kt
    navigation/StudioNavigation.kt
    ui/theme/Color.kt
    ui/theme/Theme.kt
  app/src/test/java/com/example/autojsstudio/
    CodeGenTest.kt
    DiagnoseTest.kt
```

## `gradle/libs.versions.toml` 候选

```toml
[versions]
agp = "8.11.1" # 候选；需按当前 Android Gradle 插件/Kotlin 矩阵校验
kotlin = "2.2.10" # 候选；与 Compose compiler plugin 同版
ksp = "2.2.10-2.0.2" # 必须与 Kotlin 版本对齐
compose-bom = "2025.08.00" # 候选基线
activity-compose = "1.12.2"
lifecycle = "2.9.4"
navigation = "2.9.5"
room = "2.8.1"
datastore = "1.1.7"
serialization = "1.9.0"
coroutines = "1.10.2"

[libraries]
androidx-activity-compose = { module = "androidx.activity:activity-compose", version.ref = "activity-compose" }
androidx-compose-bom = { module = "androidx.compose:compose-bom", version.ref = "compose-bom" }
androidx-compose-ui = { module = "androidx.compose.ui:ui" }
androidx-compose-material3 = { module = "androidx.compose.material3:material3" }
androidx-compose-ui-tooling = { module = "androidx.compose.ui:ui-tooling" }
androidx-lifecycle-runtime-compose = { module = "androidx.lifecycle:lifecycle-runtime-compose", version.ref = "lifecycle" }
androidx-lifecycle-viewmodel-compose = { module = "androidx.lifecycle:lifecycle-viewmodel-compose", version.ref = "lifecycle" }
androidx-navigation-compose = { module = "androidx.navigation:navigation-compose", version.ref = "navigation" }
androidx-room-runtime = { module = "androidx.room:room-runtime", version.ref = "room" }
androidx-room-ktx = { module = "androidx.room:room-ktx", version.ref = "room" }
androidx-room-compiler = { module = "androidx.room:room-compiler", version.ref = "room" }
androidx-datastore-preferences = { module = "androidx.datastore:datastore-preferences", version.ref = "datastore" }
kotlinx-serialization-json = { module = "org.jetbrains.kotlinx:kotlinx-serialization-json", version.ref = "serialization" }
kotlinx-coroutines-android = { module = "org.jetbrains.kotlinx:kotlinx-coroutines-android", version.ref = "coroutines" }
```

AGP / Kotlin / KSP / Compose 版本号仅为版本目录草案。Room KSP 处理器需通过 `ksp(libs.androidx.room.compiler)` 配置；Compose 使用 BOM platform；Room 与 DataStore 是本地存储选择，MCP 与 SAF 需独立实现。不能把 AutoJs6 Rhino 引擎嵌入或直接执行于当前 Expo Web 预览。

## 核心包职责

`core/model` 使用 Kotlinx Serialization 描述 `Project(root, modules)` 与含 `body`/`else`/`catch` 槽位的 Block DSL；`core/codegen` 生成严格模式 AutoJs6 6.8+ JavaScript；`core/diagnose` 以 ERROR/WARN 结果检测变量重赋值、循环与插件/图像资源风险。`data/local` 提供 Room 项目存档及 DataStore 偏好设置。`data/mcp` 规划支持两种连接部署：本机 AutoJs6 MCP Bridge 与局域网 Bridge；传输候选为 HTTP/SSE 或 WebSocket。它读取 `device_info` 与插件列表，调用 `device_ensure_accessibility`、`ui_explain_selector`、`yolo_detect`、`opencv_find_image`、`opencv_find_color`、`script_catalog`、`script_run_file`、`files_list`，并从 `autojs6://docs/{+path}` 读取离线文档资源。`data/workspace` 以 Storage Access Framework 授权目录读写 `.js` 文件，默认工作区建议为用户授权的 `/sdcard/脚本/`；这不是应用可自行越权访问的固定路径。上述 MCP、SAF、Intent 外部调用策略、前台服务与用户授权均待原生工程实现。

## AutoJs6 资料核对

AutoJs6 v6.8.0 发布说明注明 Rhino 更新至 2.0.0-SNAPSHOT，并将 OCR、条码、OpenCV、Offline Docs、YOLO、Flow 等能力转为插件或新增模块；`const` 重赋值会抛出 TypeError，Promise 回调按微任务语义执行。[1] 官方 OCR 原始文档确认 `ocr.mlkit/paddle/rapid` 各自支持 `recognizeText`/`detect`，使用前需要兼容插件。[2] 官方 Flow 页面示例为 `flow.wait(...).click().then(...).catch(...)`。[3] 官方 Barcode 页面提供 `barcode.detectAll(...)` 且 6.8.0 起需要独立插件。[4] AutoJs6 项目的公开 `libs.versions.toml` 可作为 Room、Lifecycle 与 AndroidX 的版本基线参考。[5]

[1]: https://github.com/SuperMonster003/AutoJs6 "AutoJs6 官方仓库与 v6.8.0 发布记录"
[2]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/api/ocr.md "AutoJs6 OCR API"
[3]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/api/flow.md "AutoJs6 Flow API"
[4]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/api/barcode.md "AutoJs6 Barcode API"
[5]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6/master/gradle/libs.versions.toml "AutoJs6 Android dependency catalog"
