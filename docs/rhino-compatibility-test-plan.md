# AutoJs6 6.8+ / Rhino 2.0 兼容测试策略

## 适用的引擎与构建依据

测试对象必须是 AutoJs6 实际使用的 Rhino 分支与宿主包装，不应只以当前 Mozilla Rhino 上游版本或浏览器 Node.js 的行为作结论。AutoJs6 的 Rhino 分支说明其 Android 适配包括反射、线程上下文、AutoJs6 作用域和 Java 互操作；宿主引用 `libs/org-mozilla-rhino-2_0_0-SNAPSHOT.jar`，并用 `slimRhinoJar` 派生 Android 运行时包。分支文档建议用 JDK 21+ 构建、Java 17 目标；Rhino 自身单测成功不等于 AutoJs6 宿主打包和设备行为验证成功。[1]

AutoJs6 6.8.0 文档发布记录对 6.8 API 签名、重载、默认值、运行条件及插件依赖进行了更新，并分别说明 6.8 的无障碍重构、Flow 与各插件能力。因此测试应把“纯语言引擎”“AutoJs6 宿主全局对象/Java 桥”“Android 权限与插件集成”分层，不要把一个桌面 Rhino 测试结果当作整体兼容证据。[2]

Mozilla Rhino 的公开兼容性表展示的是其上游发行版对 ECMAScript 特性的测试；它能帮助选择候选语法和语义用例，但不能替代 AutoJs6 的 patched fork 或其 fork-specific 的验证。[3]

版本边界：AutoJs6 文档变更记录称项目于 2026-12-02 宣布结束维护，6.8.1 为最终版本。因此“6.8+”兼容矩阵应固定到实际使用的 6.8.0/6.8.1 APK、Rhino JAR 哈希和插件版本，不应假定后续 6.8.x 行为或补丁仍会发布。[5] 官方概览还将 Rhino 能力描述为 ES5 全部支持、ES6 部分支持；Acorn 接受某种现代语法并不代表 AutoJs6 可执行它。[6]

## 建议的三层测试

1. **纯语言/代码生成层**：针对 `generateCode()` 输出建立稳定 golden tests，并用 AutoJs6 对应 Rhino JAR 的解释模式实际 parse/evaluate。覆盖 `const`/`let` 重赋值与 TDZ、块级作用域、循环闭包、函数声明/提升、try/catch/finally、数组/对象/正则、严格模式和错误行号。若 desktop smoke harness 无法提供同版本 jar，可以做 TypeScript 单测但必须标作 codegen-only，而非 Rhino pass。
2. **宿主运行时层**：在目标 AutoJs6 build 的脚本引擎中运行有边界的测试脚本，以可控 stub/fake 包装设备 APIs。单独覆盖 `Promise` settle 顺序、`async/await` 恢复、拒绝传播、引擎中止/销毁后的 continuation、Java overload/反射、线程上下文、模块加载、AutoJs6 全局 API 返回类型。所有异步测试需带 deadline，避免失败时卡住设备；每次测试写出 case id、引擎 JAR/build id、Android API、ABI、插件版本及结果。
3. **真机集成层**：只在明确授权的测试设备执行无破坏样例，再逐步测试无障碍、图像/截图生命周期、OCR/OpenCV/YOLO/Flow/Mail 插件及 SAF/Intent。每个需要权限的场景先验证权限提示和拒绝路径，再单独验证允许路径；脚本运行、数据写入、真实 app launch 必须逐例确认。以独立 test fixture 和可清理目录隔离写入，不能运行生产操作。

## 建议的兼容用例矩阵

| 维度                 | 最小用例                                                                            | 成功证据                                                     |
| -------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 引擎身份             | 核验目标 APK 中 Rhino JAR/版本与 AutoJs6 build                                      | 提取构建日志或 APK 依赖清单，记录 SHA-256                    |
| 语法                 | 项目实际输出中出现的 `const`、`let`、`async`、`await`、`for...of`、可选链等         | 目标引擎 parse 和受限 evaluate 通过；不支持的语法不生成      |
| 作用域/求值          | 块级声明、闭包捕获、函数内外 shadowing、严格模式 assignment errors                  | 精确断言值、异常类别和脚本行号                               |
| Promise/continuation | 已落定与延迟落定；resolve/reject；await 后 continuation；脚本取消/引擎释放          | 有 deadline 的最终状态断言，无悬挂任务或跨线程异常           |
| Java/宿主 API        | overload、数组/primitive 转换、Android context、`files`/`engines`/`auto` 等现行 API | 设备/host fixture 上返回值和副作用可核验                     |
| 图像与插件           | capture/clip/clone/recycle 配对；插件缺失、禁用、恢复                               | 生命周期记录；无泄漏；错误信息和恢复分支符合 6.8 文档        |
| Android/ABI          | minSdk 24，目标实际 Android 版本；armv7 与 arm64；屏幕/权限差异                     | EAS/Gradle 构建成功且每种设备实例安装、打开并运行 smoke test |
| 安全边界             | 无限循环上限、脚本取消、未授权权限、MCP 不自动调用                                  | deadline 内退出；权限拒绝不执行；MCP 调用只发生在逐次确认后  |

## 可执行测试样例与判定

把每个样例保存为单独脚本并用固定的 AutoJs6 APK 执行。语法错误用例必须单独启动，以免一个不支持的语法阻断整组测试。记录 case ID、源文件 SHA-256、AutoJs6 build、Rhino JAR SHA-256、Android API/ABI、插件版本、开始/结束时间、结果和日志。`PASS` 表示这个目标组合通过，不外推到其他 APK、ABI 或插件版本。

**作用域与闭包（`RHI-SCOPE-01`）**：预期断言值依次为 `7,10,inner,outer`；全部断言不抛异常即通过。该纯 ES5 用例不依赖 AutoJs6 宿主全局对象，单独检查捕获变量更新和函数局部遮蔽：

```javascript
(function () {
  function equal(actual, expected, label) {
    if (actual !== expected) {
      throw new Error(label + ": expected " + expected + ", got " + actual);
    }
  }
  function makeCounter(seed) {
    var count = seed;
    return function (step) {
      count += step;
      return count;
    };
  }
  var next = makeCounter(5);
  equal(next(2), 7, "closure update 1");
  equal(next(3), 10, "closure update 2");

  var name = "outer";
  (function () {
    var name = "inner";
    equal(name, "inner", "function shadow");
  })();
  equal(name, "outer", "outer binding unchanged");

})();
```

**块级作用域（`RHI-SCOPE-02`）**：单独测试 `let`；这样即使目标 parser 不支持 `let`，闭包用例仍可独立报告。

```javascript
(function () {
  {
    let blockOnly = "block";
    if (blockOnly !== "block") throw new Error("block binding value mismatch");
  }
  if (typeof blockOnly !== "undefined") {
    throw new Error("RHI-SCOPE-02 let binding escaped its block");
  }
})();
```

**`const` 重赋值与 TDZ（`RHI-CONST-01/02`）**：每项另存为脚本。重赋值要抛出 `TypeError`；在 `let` 初始化前读取要抛出引用类错误。断言错误类别和发生位置，不依赖不同构建的错误文案完全相同。

```javascript
(function () {
  const fixed = 1;
  var caught = null;
  try {
    fixed = 2;
  } catch (error) {
    caught = error;
  }
  if (!caught || String(caught).indexOf("TypeError") < 0) {
    throw new Error("RHI-CONST-01 expected const reassignment TypeError");
  }
})();
```

```javascript
(function () {
  var caught = null;
  try {
    (function () {
      var beforeInit = later;
      let later = 1;
      return beforeInit;
    })();
  } catch (error) {
    caught = error;
  }
  if (!caught || String(caught).indexOf("ReferenceError") < 0) {
    throw new Error("RHI-CONST-02 expected TDZ ReferenceError");
  }
})();
```

Promise/async 用例的测试 runner 必须注入 `__reportTest(id, status, detail)`，在脚本结束或异常时记录结果，并设置有限 deadline（例如 3 秒）。该回调是测试夹具，不是 AutoJs6 内置全局；超时后停止该测试引擎，并记录为 timeout，而不是让整台设备一直等待。

**Promise 微任务次序（`RHI-PROMISE-01`）**：不使用 `async/await`，只断言同步代码与 Promise 回调的先后；这使 Promise 调度结果不再受 async 语法解析能力影响。

```javascript
var trace = [];
Promise.resolve().then(function () {
  trace.push("microtask");
});
trace.push("sync");
Promise.resolve().then(function () {
  if (trace.join(",") !== "sync,microtask") {
    throw new Error("unexpected job order: " + trace.join(","));
  }
  __reportTest("RHI-PROMISE-01", "PASS", trace.join(","));
}, function (error) {
  __reportTest("RHI-PROMISE-01", "FAIL", String(error));
});
```

**async/await 完成与拒绝传播（`RHI-ASYNC-01/02`）**：分别保存为独立脚本，以便把 async 语法解析失败与 Promise rejection 行为区分开来。

```javascript
(async function () {
  var value = await Promise.resolve(7);
  if (value !== 7) throw new Error("RHI-ASYNC-01 await value mismatch");
})().then(function () {
  __reportTest("RHI-ASYNC-01", "PASS", "resolved");
}, function (error) {
  __reportTest("RHI-ASYNC-01", "FAIL", String(error));
});
```

```javascript
(async function () {
  try {
    await Promise.reject(new Error("sentinel"));
  } catch (error) {
    if (String(error).indexOf("sentinel") < 0) {
      throw new Error("RHI-ASYNC-02 rejection detail lost");
    }
    return;
  }
  throw new Error("RHI-ASYNC-02 expected rejection");
})().then(function () {
  __reportTest("RHI-ASYNC-02", "PASS", "rejection propagated");
}, function (error) {
  __reportTest("RHI-ASYNC-02", "FAIL", String(error));
});
```

另建 `HOST-PROMISE-01`，在宿主线程延迟 resolve/reject 后检查 continuation 所在线程与引擎停止后的行为。该项依赖真实 AutoJs6 宿主调度，不能只用桌面 Rhino 单测代替。Rhino 分支对 async/Promise 的实现细节随构建变更，必须记录实际 APK/JAR，不从 Mozilla 上游推断。[1] [5]

**Java 互操作（`HOST-JAVA-01`）**：在 AutoJs6 实际宿主中检查 Java 类查找、方法调用和 Java 返回值到 JS 值的转换；类可找到且元素/长度断言通过才算通过。

```javascript
var values = new java.util.ArrayList();
values.add("alpha");
values.add("beta");
if (Number(values.size()) !== 2 || String(values.get(1)) !== "beta") {
  throw new Error("HOST-JAVA-01 Java collection interop mismatch");
}
```

**宿主截图与图像生命周期（`HOST-IMAGE-01`）**：仅在经授权的测试设备运行；先按 AutoJs6 提示授予所需的屏幕捕获能力。此例不触摸其他应用；无截图权限时把权限拒绝单独记为预期拒绝，不要改写成通过。

```javascript
var screenshot = images.captureScreen();
if (screenshot == null) throw new Error("captureScreen returned null");
try {
  if (Number(screenshot.getWidth()) <= 0) {
    throw new Error("invalid screenshot width");
  }
} finally {
  screenshot.recycle();
}
```

AutoJs6 插件用例应分别在插件缺失、已安装、被禁用和恢复后运行；每个状态预期的 API 可用性和错误路径都单独记录。设备权限、无障碍、SAF 和悬浮层测试见下方原生蓝图，不应从代码生成或静态诊断结果推断设备端已通过。

对异步代码尤其要避免从其他 Rhino 分支推断 Promise 线程/调度语义。需要按 AutoJs6 引擎宿主用例实测：谁完成 Promise、continuation 回到哪个线程、引擎结束时任务如何收尾，以及宿主异常/拒绝如何上报。

## 本项目静态诊断器的覆盖与误报边界

`lib/autojs/diagnose.ts` 使用 Acorn 解析 JavaScript AST，并用 `eslint-scope` 分辨声明、参数、块级作用域和闭包引用。当前检查包含 const 非初始化写入、未解析标识符读/裸写、插件根标识符、`while`/`do...while`/`for` 的恒真或无条件测试循环及安全整数范围内且循环体未写回计数器的简单有界 `for`、基本不可达语句，以及 `images.captureScreen()` / `images.clip()` 赋值给直接标识符后的 `recycle()` 控制流线索。循环出口分析会区分 break、continue 与正常路径。图像规则按直接变量绑定检查 try/finally、显式 return/throw、条件分支、遮蔽以及 recycle 前再次赋值；测试覆盖了这些代表性路径。

这不是 ECMAScript 完整类型检查器，也不是 Rhino parser。宿主全局白名单不完整时可能把 Java/AutoJs6 动态注入对象提示为未定义；`eval`、`with`、跨函数别名、属性容器中的图像所有权、闭包/异步回调对循环变量的动态写入、复杂 switch/label 与动态循环边界不做完备证明。非 finally 的图像释放只按显式语句和常规控制流路径判断，不能证明 API 抛错时一定释放；跨分支资源别名也可能给出保守警告。诊断结果只作编辑期线索；兼容通过证据必须来自目标 AutoJs6 build 的实际引擎及设备测试。

## 当前项目构建配置检查

本仓库是 Expo SDK 58 / React Native 0.88.1 的 Managed Mobile 项目；目前仅有动态 `app.config.ts`，没有 `android/`、`ios/`、`eas.json`、Gradle wrapper、AndroidManifest 或 AutoJs6/Rhino JAR/Gradle 依赖。因此不能在当前仓库里构建或声称已有 AutoJs6 原生 APK。`expo-build-properties` 插件配置 Android `minSdkVersion: 24` 和 ABI `armeabi-v7a`、`arm64-v8a`；这属于 Expo prebuild 原生目录生成参数，不会自行加入 AutoJs6/Rhino 或无障碍/SAF/悬浮服务能力。[4]

`expo config --type public --json` 的 effective Android 权限字段列出 `POST_NOTIFICATIONS`、`RECORD_AUDIO`、`MODIFY_AUDIO_SETTINGS`、`FOREGROUND_SERVICE` 和 `FOREGROUND_SERVICE_MEDIA_PLAYBACK`。后四项来自当前 Expo audio/video 插件解析结果；该字段不是 prebuild 后的最终合并 Manifest。源码中存在 deep-link intent filter，并启用 video 后台播放与画中画；但没有声明 `AccessibilityService`、悬浮窗、SAF 文件提供者或 AutoJs6 Bridge 服务。由于未执行 prebuild，当前没有合并后的 Manifest 可供审核。上述音视频配置与 AutoJs6 无障碍自动化权限不是一回事。

开始原生桥接前，先选择两种明确方向之一：**独立控制器 app + 用户另行部署/授权的 AutoJs6 Bridge**（保留当前 Expo App，Android 应用/设备上另外部署 Bridge），或 **单独建立 Kotlin Android 宿主**（导入/构建 AutoJs6 对应 Rhino 和宿主 API）。不要将 AutoJs6 引擎复制进当前应用仅凭依赖存在就宣称可运行。若需要 Android 模拟器验证，当前 ABI 列表不含 x86/x86_64，需要在专门的测试 build profile 中加相应 ABI 或使用 ARM 实机；变更前先确认用户目标设备。Android 原生构建与安装按 Expo Dashboard 的用户动作/设备操作完成，不能从当前 Sandbox 假称已产出 APK。[4]

## 本轮本地验证记录

`pnpm check`、`pnpm lint`、`pnpm test`（60 passed、1 skipped）、`pnpm build` 与 Expo Web export 均在本轮通过；Android Expo JavaScript bundle 在 `--no-bytecode` 模式通过。默认 Android export 的 Hermes 编译因当前主机为 `aarch64`、已安装 `hermesc` 是 x86-64 ELF 而失败；因此不能声称 Hermes 字节码验证通过。`pnpm build` 只打包 Express/tRPC 服务端，Expo export 只验证 JS/静态 bundle，不是 Gradle/APK/AAB 构建。当前没有运行 AutoJs6 Rhino、MCP Bridge 或授权设备。

## References

[1]: https://github.com/SuperMonster003/Rhino-For-AutoJs6 "Rhino for AutoJs6 repository and integration instructions"
[2]: https://github.com/SuperMonster003/AutoJs6-Documentation/releases "AutoJs6 Documentation release 6.8.0"
[3]: https://mozilla.github.io/rhino/compat/engines.html "Mozilla Rhino JavaScript compatibility matrix"
[4]: https://docs.expo.dev/versions/v58.0.0/sdk/build-properties/ "Expo SDK 58 Build Properties"
[5]: https://raw.githubusercontent.com/SuperMonster003/AutoJs6-Documentation/master/.changelog/CHANGELOG-en.md "AutoJs6 6.8.1 final release and end-of-maintenance notice"
[6]: https://docs.autojs6.com/#/overview "AutoJs6 engine and language support overview"
