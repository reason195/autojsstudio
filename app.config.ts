// Load environment variables with proper priority (system > .env)
import "./scripts/load-env.js";
import type { ExpoConfig } from "expo/config";

// Android package / iOS bundle identifier.
// Each dot-separated segment must start with a letter.
const bundleId = "autojs6.mobile.studio.expo";
const APP_SCHEME = "autojs6studioexpo";

const androidVersionCodeInput = process.env.ANDROID_VERSION_CODE ?? "1";
if (!/^[1-9]\d*$/.test(androidVersionCodeInput)) {
  throw new Error("ANDROID_VERSION_CODE must be a positive integer.");
}
const androidVersionCode = Number(androidVersionCodeInput);
if (!Number.isSafeInteger(androidVersionCode)) {
  throw new Error("ANDROID_VERSION_CODE must be a safe integer.");
}

const env = {
  appName: "AutoJs6 Mobile Studio",
  appSlug: "autojs6-mobile-studio",
  scheme: APP_SCHEME,
  iosBundleId: bundleId,
  androidPackage: bundleId,
};

// Expo serializes this browser-safe subset into native and web bundles.
// Server-only secrets must never enter this object.
const publicRuntime = {
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
};

const config: ExpoConfig = {
  name: env.appName,
  slug: env.appSlug,
  version: "1.0.0",
  extra: publicRuntime,
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: env.scheme,
  userInterfaceStyle: "automatic",
  ios: {
    supportsTablet: true,
    bundleIdentifier: env.iosBundleId,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    adaptiveIcon: {
      backgroundColor: "#09100E",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    package: env.androidPackage,
    versionCode: androidVersionCode,
    permissions: ["POST_NOTIFICATIONS"],
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: env.scheme,
            host: "*",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    bundler: "metro",
    output: "static",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "./scripts/withAndroidUploadSigning.js",
    "expo-asset",
    "expo-router",
    [
      "expo-audio",
      {
        microphonePermission:
          "Allow $(PRODUCT_NAME) to access your microphone.",
      },
    ],
    [
      "expo-video",
      {
        supportsBackgroundPlayback: true,
        supportsPictureInPicture: true,
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash-icon.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#09100E",
        dark: {
          backgroundColor: "#09100E",
        },
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          buildArchs: ["armeabi-v7a", "arm64-v8a"],
          minSdkVersion: 24,
          // Local MCP bridges and local OpenAI-compatible services use HTTP.
          // Keep this for personal/test builds; remove it for production.
          usesCleartextTraffic: true,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
