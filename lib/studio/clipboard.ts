/**
 * Cross-platform clipboard helper:
 * - Web: prefers `navigator.clipboard.writeText`, with `document.execCommand("copy")` fallback
 *   so LAN HTTP previews can still copy text.
 * - Native (Android / iOS): dynamically calls `expo-clipboard` (`setStringAsync`).
 * Never throws; returns `true` on success and `false` otherwise.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const nav = (
    globalThis as {
      navigator?: { clipboard?: { writeText?: (value: string) => Promise<void> } };
    }
  )?.navigator;

  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to native or DOM fallback.
    }
  }

  try {
    const expoClipboard = (await import("expo-clipboard")) as {
      setStringAsync?: (value: string) => Promise<boolean | void>;
    };
    if (typeof expoClipboard?.setStringAsync === "function") {
      await expoClipboard.setStringAsync(text);
      return true;
    }
  } catch {
    // Module unavailable in current runtime (e.g. unit test / non-native web).
  }

  const doc = (
    globalThis as {
      document?: {
        createElement?: (tag: string) => {
          value: string;
          style: Record<string, string>;
          setAttribute?: (k: string, v: string) => void;
          focus?: () => void;
          select?: () => void;
        };
        body?: {
          appendChild?: (node: unknown) => void;
          removeChild?: (node: unknown) => void;
        };
        execCommand?: (command: string) => boolean;
      };
    }
  )?.document;

  if (doc?.createElement && doc.body?.appendChild && doc.body?.removeChild && doc.execCommand) {
    try {
      const textarea = doc.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute?.("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      doc.body.appendChild(textarea);
      textarea.focus?.();
      textarea.select?.();
      const ok = Boolean(doc.execCommand("copy"));
      doc.body.removeChild(textarea);
      if (ok) return true;
    } catch {
      // Ignore DOM fallback errors.
    }
  }

  return false;
}
