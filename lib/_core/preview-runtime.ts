/**
 * Web preview runtime: lets the Expo web build receive safe-area insets from
 * an embedding preview container. Native builds do not use this file.
 */
import { Platform } from "react-native";
import type { Metrics } from "react-native-safe-area-context";

type SafeAreaInsets = { top: number; right: number; bottom: number; left: number };
type SafeAreaCallback = (metrics: Metrics) => void;

interface PreviewMessage {
  type: "SpacePreviewerChannel";
  payload: {
    type: string;
    from: "container" | "content";
    to: "container" | "content";
    payload: Record<string, unknown>;
  };
}

let safeAreaCallback: SafeAreaCallback | null = null;

function isInIframe(): boolean {
  if (Platform.OS !== "web") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isValidInsets(payload: Record<string, unknown>): payload is SafeAreaInsets {
  return (
    typeof payload.top === "number" &&
    typeof payload.bottom === "number" &&
    typeof payload.left === "number" &&
    typeof payload.right === "number"
  );
}

function handleMessage(event: MessageEvent<unknown>): void {
  const data = event.data as PreviewMessage | undefined;
  if (!data || data.type !== "SpacePreviewerChannel") return;
  const { payload } = data;
  if (!payload || payload.to !== "content") return;

  if (payload.type === "setSafeAreaInsets" && isValidInsets(payload.payload) && safeAreaCallback) {
    const insets = payload.payload;
    const frame = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    safeAreaCallback({ insets, frame });
  }
}

/** Subscribe to safe-area updates from an embedding preview container. */
export function subscribeSafeAreaInsets(callback: SafeAreaCallback): () => void {
  safeAreaCallback = callback;
  if (Platform.OS === "web" && isInIframe()) {
    window.addEventListener("message", handleMessage);
  }
  return () => {
    if (safeAreaCallback === callback) {
      safeAreaCallback = null;
    }
    if (Platform.OS === "web" && isInIframe()) {
      window.removeEventListener("message", handleMessage);
    }
  };
}

export function isRunningInPreviewIframe(): boolean {
  return Platform.OS === "web" && isInIframe();
}
