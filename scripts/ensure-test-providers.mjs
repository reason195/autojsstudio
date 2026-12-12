import fs from "node:fs";
import path from "node:path";

// 安全护栏：EXPO_PUBLIC_BUNDLE_TEST_PROVIDERS=1 会把本地预设（含 MCP Token / AI Key）
// 明文内联进 JS bundle。release 构建下必须再显式声明一次 EXPO_ALLOW_RELEASE_PRESETS=1，
// 避免「顺手打开环境变量」把凭据打进别人能下载到的 APK。
const bundlingPresets = process.env.EXPO_PUBLIC_BUNDLE_TEST_PROVIDERS === "1";
const isProductionBuild =
  process.env.NODE_ENV === "production" || process.env.EAS_BUILD_PROFILE === "production";
if (bundlingPresets && isProductionBuild && process.env.EXPO_ALLOW_RELEASE_PRESETS !== "1") {
  console.error(
    [
      "",
      "✗ 拒绝构建：EXPO_PUBLIC_BUNDLE_TEST_PROVIDERS=1 会把 lib/dev/test-providers.local.json",
      "  里的 Bearer Token / API Key 明文打进 APK。",
      "  个人测试包请显式追加 EXPO_ALLOW_RELEASE_PRESETS=1；对外分发请关闭该变量。",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

const target = path.resolve(process.cwd(), "lib/dev/test-providers.local.json");
if (fs.existsSync(target)) {
  process.exit(0);
}

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(
  target,
  `${JSON.stringify({ autoExecuteTools: false, mcp: [], ai: [] }, null, 2)}\n`,
  "utf8",
);
console.log("Created empty lib/dev/test-providers.local.json (local test config only).");
