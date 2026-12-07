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

## 部署方案比较与建议

**当前推荐：先保留 Expo 控制器，连接用户已安装并明确授权的 AutoJs6/Bridge。** 这与现有项目边界一致：控制器负责编辑、静态诊断、显示工具参数和逐次确认；AutoJs6/Bridge 负责设备侧执行。它避免把 AutoJs6 的 patched Rhino、宿主全局对象、插件和设备权限复制进一个 Expo 应用，交付风险和初期维护量最低。代价是需要单独安装/启动 Bridge，协议、版本和可用工具受 Bridge 实现约束；控制器也不能把 Bridge 未提供的 API 伪装成本机能力。若 Bridge 位于局域网，应实现明确配对、短期令牌、传输加密和逐次调用确认，不能把无认证 HTTP 服务暴露到全网。

**选择独立 Kotlin 宿主的条件：**产品必须在一个 Android 包中管理脚本、SAF 工作区、原生 UI 或悬浮入口，且不能依赖另一应用的 Bridge；团队也愿意维护 AutoJs6 引擎打包、Java/Android 宿主接口、插件装配、ABI、升级和安全修复。单纯加入 Rhino JAR 并不会得到 `auto`、`images`、无障碍、插件或 AutoJs6 的线程/作用域行为；宿主需实现并按目标版本验证这些集成。AutoJs6 6.8.1 已是最终维护版本，因此独立宿主还需固定其来源与 JAR 哈希，并承担 fork 不再更新后的维护责任。[1] [6]

两种方案都要将 **Bridge/引擎执行** 与 **控制器 UI** 作为独立信任边界。先完成脚本预览、dry-run/参数审查、明确的每次执行确认和可审计结果；只有当 Bridge 无法满足一个明确的原生需求时，才启动独立 Kotlin 宿主评估。建议第一阶段不在控制器中声明无障碍服务或悬浮服务；SAF 仅在用户确实要从该控制器浏览/编辑本地脚本时接入。

## Manifest、SAF 与悬浮入口配置

当前 Expo 仓库没有 `android/` 目录或 `AndroidManifest.xml`，也没有下列服务类或资源文件。因此以下内容是 **原生工程实施模板**，不是当前构建已经采用的 Manifest。Expo 的原生清单修改应通过 config plugin 的 `withAndroidManifest` 在 prebuild 阶段完成，并在后续检查生成及合并 Manifest；不能只添加配置字符串就宣称服务可用。[12]

### AccessibilityService：只在应用自身实现无障碍服务时添加

无障碍服务必须有真实的 `AccessibilityService` 子类和资源配置。服务声明上的 `android:permission` 必须是 `android.permission.BIND_ACCESSIBILITY_SERVICE`，并带系统 action 和指向 `res/xml` 的 metadata；该值不应写成 `<uses-permission>`。只请求完成产品功能所需的事件和能力，避免无条件订阅所有窗口事件。[7]

```xml
<!-- AndroidManifest.xml：只有 StudioAccessibilityService 已实现时才加入。 -->
<service
    android:name=".accessibility.StudioAccessibilityService"
    android:label="@string/accessibility_service_label"
    android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"
    android:exported="true">
    <intent-filter>
        <action android:name="android.accessibilityservice.AccessibilityService" />
    </intent-filter>
    <meta-data
        android:name="android.accessibilityservice"
        android:resource="@xml/studio_accessibility_service" />
</service>
```

```xml
<!-- app/src/main/res/xml/studio_accessibility_service.xml：按已实现功能缩小事件范围。 -->
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeViewFocused"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:notificationTimeout="100"
    android:canRetrieveWindowContent="true"
    android:canPerformGestures="true" />
```

服务类还必须实现 `onAccessibilityEvent` 与 `onInterrupt`。在设置中由用户主动启用；Manifest 声明不会绕过系统授权。当前 AutoJs Studio 是通用自动化控制器，不应把 `isAccessibilityTool` 设为 `true` 来规避审核。若未来以 AccessibilityService 直接执行自动化并通过 Google Play 分发，必须按 Google Play 当前政策完成申报、应用内显著披露与肯定式同意；政策举例明确将自动化工具与辅助工具区分。[11]

### SAF：由系统文件选择器授权，不需要一个“SAF service”

若目标是让用户选取自己的脚本目录，使用 `ACTION_OPEN_DOCUMENT_TREE`。系统选择器返回 URI 和读写 grant；应用只应持久化用户实际授予的 URI 权限。此方式不需要 `READ_EXTERNAL_STORAGE`、`WRITE_EXTERNAL_STORAGE` 或 `MANAGE_EXTERNAL_STORAGE`，也不需要在 Manifest 增加文件服务。Android 11 及以上对存储根目录、Download、`Android/data` 与 `Android/obb` 有选择限制；不能硬编码并假设 `/sdcard/脚本/` 一定可选。[8]

```kotlin
// 在 Activity 中启动；resultData.flags 中保留系统实际授予的 read/write 标记。
private val chooseScriptTree = registerForActivityResult(
    ActivityResultContracts.StartActivityForResult()
) { result ->
    if (result.resultCode == Activity.RESULT_OK) {
        result.data?.let { resultData ->
            val uri = resultData.data ?: return@let
            val mask = Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            val flags = resultData.flags and mask
            if (flags != 0) {
                contentResolver.takePersistableUriPermission(uri, flags)
                // 将 uri.toString() 与所授 flags 存入 DataStore/Room；处理撤销和失效。
                selectedTreeUri = uri.toString()
            }
        }
    }
}

fun pickScriptFolder() {
    chooseScriptTree.launch(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE))
}
```

使用原始 `ACTION_OPEN_DOCUMENT_TREE` Intent 并接收 `resultData` 时，应从返回 Intent 的 flags 中取出 read/write grant，再调用 `ContentResolver.takePersistableUriPermission(uri, flags)`，持久保存 URI；不要无条件假定两种 grant 都已返回。[8]

### 悬浮入口：权限、服务类和前台服务是三件不同的事

只有确实要在其他应用上方绘制控制器浮窗时，才考虑声明 `SYSTEM_ALERT_WINDOW`、请求用户到系统设置页授权，并在运行时检查 `Settings.canDrawOverlays()`。该权限属于特殊访问，不是普通运行时弹窗；系统设置入口是 `Settings.ACTION_MANAGE_OVERLAY_PERMISSION`。[9] [13] 有浮窗不等于必须有前台服务。若实现 `OverlayService`，Manifest 中的 service 必须与真实类名一致并默认不导出：

```xml
<!-- 仅当应用具有真实 OverlayService 并确实需要跨应用浮窗时才加入。 -->
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
<application>
    <service
        android:name=".overlay.OverlayService"
        android:exported="false" />
</application>
```

若服务需要调用 `startForeground()`，Android 14/API 34 起还要按实际工作声明相符的 `android:foregroundServiceType` 与相应权限；不要仅为常驻或浮窗随意使用 `specialUse`。后台启动限制、通知和停止/回收路径也须在目标 API 实测。[10]

对当前 Expo 工程，推荐处理顺序是：先决定部署方案并建立带真实类/资源的 Android 工程；再用 config plugin 修改原生文件；随后执行 prebuild，审阅 **合并后的最终 Manifest**，确认类名、metadata、权限最小化与 exported 规则；最后按拒绝/允许/撤销及重启恢复路径在每个目标 Android API 验证。不要在现有 `app.config.ts` 里添加会指向不存在类的 service 声明。

## AutoJs6 资料核对

AutoJs6 v6.8.0 发布说明注明 Rhino 更新至 2.0.0-SNAPSHOT，并将 OCR、条码、OpenCV、Offline Docs、YOLO、Flow 等能力转为插件或新增模块；`const` 重赋值会抛出 TypeError，Promise 回调按微任务语义执行。[1] 官方 OCR 原始文档确认 `ocr.mlkit/paddle/rapid` 各自支持 `recognizeText`/`detect`，使用前需要兼容插件。[2] 官方 Flow 页面示例为 `flow.wait(...).click().then(...).catch(...)`。[3] 官方 Barcode 页面提供 `barcode.detectAll(...)` 且 6.8.0 起需要独立插件。[4] AutoJs6 项目的公开 `libs.versions.toml` 可作为 Room、Lifecycle 与 AndroidX 的版本基线参考。[5]

[1]: https://github.com/SuperMonster003/AutoJs6 "AutoJs6 官方仓库与 v6.8.0 发布记录"
[2]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/api/ocr.md "AutoJs6 OCR API"
[3]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/api/flow.md "AutoJs6 Flow API"
[4]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/api/barcode.md "AutoJs6 Barcode API"
[5]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6/master/gradle/libs.versions.toml "AutoJs6 Android dependency catalog"
[6]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/.changelog/CHANGELOG-en.md "AutoJs6 6.8.1 final version and end of maintenance"
[7]: https://developer.android.com/guide/topics/ui/accessibility/service "Android Developers accessibility service guide"
[8]: https://developer.android.com/training/data-storage/shared/documents-files "Android Developers Storage Access Framework"
[9]: https://developer.android.com/reference/android/Manifest.permission "Android manifest permissions reference"
[10]: https://developer.android.com/develop/background-work/services/fgs/service-types "Android foreground service type requirements"
[11]: https://support.google.com/googleplay/android-developer/answer/10964491?hl=en "Google Play AccessibilityService API policy"
[12]: https://docs.expo.dev/config-plugins/mods/ "Expo config plugin native mods"
[13]: https://developer.android.com/reference/android/provider/Settings "Android Settings API"
