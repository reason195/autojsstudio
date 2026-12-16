import { isRecord } from "../shared/guards";

export type AutoJsMcpErrorCode =
  | "PAIRING_REQUIRED"
  | "PAIRING_DENIED"
  | "TOOL_DISABLED"
  | "A11Y_SERVICE_NOT_RUNNING"
  | "PLUGIN_UNAVAILABLE"
  | "HOST_UNAVAILABLE"
  | "NODE_REF_STALE"
  | "NODE_NOT_FOUND"
  | "ACTION_FAILED"
  | "CAPABILITY_DENIED"
  | "LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "INVALID_ARGUMENTS"
  | "TIMEOUT"
  | "HOST_ERROR"
  | "SCREEN_CONSENT_COOLDOWN"
  | "AUTH_FAILED"
  | "RPC_ERROR"
  | "TOOL_ERROR";

export type ClassifiedMcpError = {
  code: AutoJsMcpErrorCode;
  message: string;
  retryAfterMs?: number;
  fingerprint?: string;
};

const RETRY_AFTER_MS_RE = /retryAfterMs\s*[":=]+\s*(\d+)/;
const CONSENT_COOLDOWN_RE =
  /(?:screen capture|media[_\s-]?projection|consent).*?(?:denied|unanswered|cooldown|60\s*s)/i;
const TOOL_GROUP_HINT_RE = /switched off by the (\w+) group|enable the (\w+) group/i;

function clip(text: string, max = 240): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

function tryParseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractTextFromToolResult(result: unknown): string {
  if (typeof result === "string") return result;
  if (Array.isArray(result)) {
    return result
      .map((part) => {
        if (typeof part === "string") return part;
        if (isRecord(part) && typeof part.text === "string") return part.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (isRecord(result)) {
    if (typeof result.text === "string") return result.text;
    if (Array.isArray(result.content)) return extractTextFromToolResult(result.content);
  }
  return "";
}

/**
 * Classifies top-level JSON-RPC `error` payloads from AutoJs6 MCP Server v1.4.0
 * (especially `PAIRING_REQUIRED` with fingerprint and `PAIRING_DENIED` with reason).
 */
export function classifyRpcErrorObject(
  errorObj: Record<string, unknown>,
  label = "MCP Bridge",
): ClassifiedMcpError | null {
  const msg = typeof errorObj.message === "string" ? errorObj.message : "";
  const data = isRecord(errorObj.data) ? errorObj.data : undefined;
  const dataCode = typeof data?.code === "string" ? data.code.trim() : "";

  if (dataCode === "PAIRING_REQUIRED" || msg.includes("PAIRING_REQUIRED")) {
    const fingerprint = typeof data?.fingerprint === "string" ? data.fingerprint.trim() : "";
    const fpNote = fingerprint ? `（配对码：${fingerprint}）` : "";
    return {
      code: "PAIRING_REQUIRED",
      fingerprint: fingerprint || undefined,
      message: `${label} 等待手机配对确认${fpNote}：请在手机弹窗点击「允许」（约 60 秒内；若未弹窗，请打开 AutoJs6 → 插件 → MCP 服务器 设置页确认），然后重试。`,
    };
  }

  if (dataCode === "PAIRING_DENIED" || msg.includes("PAIRING_DENIED")) {
    const reason = typeof data?.reason === "string" ? data.reason.trim() : "";
    const reasonNote = reason ? `（原因：${reason}）` : "";
    return {
      code: "PAIRING_DENIED",
      message: `${label} 配对请求被拒绝或已超时${reasonNote}，请稍后重试并在手机上点击「允许」。`,
    };
  }

  return null;
}

/**
 * Classifies `tools/call` responses where `isError: true` using AutoJs6 MCP Server v1.4.0
 * `structuredContent` (`code`, `message`, `hint`, `retryAfterMs`) and text fallbacks.
 */
export function classifyToolFailure(
  toolName: string,
  result: unknown,
): ClassifiedMcpError | null {
  if (!isRecord(result) || result.isError !== true) return null;

  const text = extractTextFromToolResult(result);
  const structured = isRecord(result.structuredContent)
    ? result.structuredContent
    : tryParseJsonObject(text);

  const rawCode =
    typeof structured?.code === "string" ? structured.code.trim().toUpperCase() : "";
  const rawMsg =
    (typeof structured?.message === "string" && structured.message.trim()) ||
    text.trim() ||
    `${toolName} 返回错误`;
  const rawHint = typeof structured?.hint === "string" ? structured.hint.trim() : "";
  const retryFromMeta =
    typeof structured?.retryAfterMs === "number" && Number.isFinite(structured.retryAfterMs)
      ? structured.retryAfterMs
      : undefined;
  const retryFromText = RETRY_AFTER_MS_RE.exec(text)?.[1];
  const retryAfterMs =
    retryFromMeta ?? (retryFromText ? Number.parseInt(retryFromText, 10) : undefined);

  const safeMsg = clip(rawMsg);
  const safeHint = rawHint ? clip(rawHint, 160) : "";
  const withHint = (base: string) => (safeHint ? `${base}（提示：${safeHint}）` : base);

  const knownCodes: AutoJsMcpErrorCode[] = [
    "PAIRING_REQUIRED",
    "PAIRING_DENIED",
    "TOOL_DISABLED",
    "PLUGIN_UNAVAILABLE",
    "HOST_UNAVAILABLE",
    "A11Y_SERVICE_NOT_RUNNING",
    "NODE_REF_STALE",
    "NODE_NOT_FOUND",
    "ACTION_FAILED",
    "CAPABILITY_DENIED",
    "LIMIT_EXCEEDED",
    "RATE_LIMITED",
    "INVALID_ARGUMENTS",
    "TIMEOUT",
    "HOST_ERROR",
  ];

  const resolvedCode: AutoJsMcpErrorCode =
    (knownCodes.find((c) => c === rawCode) as AutoJsMcpErrorCode | undefined) ??
    knownCodes.find((c) => text.includes(c)) ??
    "TOOL_ERROR";

  switch (resolvedCode) {
    case "PAIRING_REQUIRED":
      return {
        code: "PAIRING_REQUIRED",
        message: `手机等待配对确认：请在手机上点「允许」（约 60 秒内；若未弹窗请打开 AutoJs6 → 插件 → MCP 服务器 设置页），然后重试。`,
      };
    case "PAIRING_DENIED":
      return {
        code: "PAIRING_DENIED",
        message: `手机拒绝了配对请求或已超时，请稍后重试并在手机上点「允许」。`,
      };
    case "TOOL_DISABLED": {
      const match = TOOL_GROUP_HINT_RE.exec(rawMsg);
      const group = match?.[1] || match?.[2] || "";
      const groupTip =
        group === "ui_gesture"
          ? "请在手机 AutoJs6 → MCP 服务器设置 → 工具权限中开启「手势 / 坐标（ui_gesture）」分组，或改用控件选择器操作"
          : group === "shell"
            ? "请在手机 AutoJs6 → MCP 服务器设置 → 工具权限中开启「Shell 命令（shell）」分组"
            : group === "files_delete"
              ? "请在手机 AutoJs6 → MCP 服务器设置 → 工具权限中开启「文件删除（files_delete）」分组"
              : group
                ? `请在手机 AutoJs6 → MCP 服务器设置 → 工具权限中开启「${group}」分组`
                : "请在手机 AutoJs6 → MCP 服务器设置 → 工具权限中开启对应工具分组";
      return {
        code: "TOOL_DISABLED",
        message: `工具 ${toolName} 未启用：${groupTip}。`,
      };
    }
    case "A11Y_SERVICE_NOT_RUNNING":
      return {
        code: "A11Y_SERVICE_NOT_RUNNING",
        message:
          "手机 AutoJs6 无障碍服务未运行：请在系统「无障碍」设置中开启 AutoJs6（Android 13+ 需先在应用信息页允许受限设置）。",
      };
    case "PLUGIN_UNAVAILABLE":
      return {
        code: "PLUGIN_UNAVAILABLE",
        message: withHint(`所需 AutoJs6 插件未安装、已停用或版本不兼容：${safeMsg}`),
      };
    case "HOST_UNAVAILABLE":
      return {
        code: "HOST_UNAVAILABLE",
        message:
          "MCP 服务在线，但 AutoJs6 宿主未连接：请在手机打开 AutoJs6 并重新开启抽屉里的「MCP 服务器」开关。",
      };
    case "NODE_REF_STALE":
      return {
        code: "NODE_REF_STALE",
        message: "节点引用已失效（界面已刷新或窗口已切换）：请重新读取界面树后再操作。",
      };
    case "NODE_NOT_FOUND":
      return {
        code: "NODE_NOT_FOUND",
        message: withHint(`当前界面未找到匹配控件：${safeMsg}`),
      };
    case "ACTION_FAILED":
      return {
        code: "ACTION_FAILED",
        message: withHint(`目标节点或系统拒绝了该操作：${safeMsg}`),
      };
    case "CAPABILITY_DENIED":
      return {
        code: "CAPABILITY_DENIED",
        message: withHint(`AutoJs6 宿主权限或插件授权不足，已拒绝调用 ${toolName}：${safeMsg}`),
      };
    case "LIMIT_EXCEEDED":
      return {
        code: "LIMIT_EXCEEDED",
        message: withHint(`请求或结果超出设备预算限制：${safeMsg}`),
      };
    case "RATE_LIMITED": {
      const isScreenQuota =
        toolName === "screen_capture" ||
        /screenshot|30\s*per/i.test(rawMsg);
      const waitText =
        retryAfterMs && retryAfterMs > 0
          ? `，约 ${Math.ceil(retryAfterMs / 1000)} 秒后可重试`
          : "";
      const prefix = isScreenQuota
        ? "截屏/屏幕识别触发限流（设备侧每分钟 30 次共享配额）"
        : "MCP 调用频率过快触发限流（设备侧每秒 20 次上限）";
      return {
        code: "RATE_LIMITED",
        retryAfterMs,
        message: `${prefix}${waitText}。`,
      };
    }
    case "INVALID_ARGUMENTS":
      return {
        code: "INVALID_ARGUMENTS",
        message: `${toolName} 参数被设备拒绝：${safeMsg}`,
      };
    case "TIMEOUT":
      return {
        code: "TIMEOUT",
        message: withHint(`${toolName} 执行超时：${safeMsg}`),
      };
    case "HOST_ERROR": {
      if (CONSENT_COOLDOWN_RE.test(rawMsg)) {
        return {
          code: "SCREEN_CONSENT_COOLDOWN",
          retryAfterMs: 60_000,
          message:
            "手机截屏授权被拒绝或未应答，当前会话 60 秒内处于冷却期：建议开启 AutoJs6 无障碍服务（Android 11+ 免授权截屏），或 60 秒后重试。",
        };
      }
      return {
        code: "HOST_ERROR",
        message: withHint(`${toolName} 宿主执行失败：${safeMsg}`),
      };
    }
    default:
      return {
        code: "TOOL_ERROR",
        message: withHint(safeMsg),
      };
  }
}

/**
 * Classifies HTTP 401/403 authentication errors separately from generic network failures.
 */
export function formatHttpAuthError(status: number, rawDetail?: string): string | null {
  if (status === 401) {
    return "鉴权失败（HTTP 401）：Bearer Token 缺失或不正确，请核对手机 AutoJs6 → MCP 服务器 设置页中的令牌。";
  }
  if (status === 403) {
    const extra = rawDetail?.trim() ? `（${clip(rawDetail, 120)}）` : "";
    return `访问被拒绝（HTTP 403）：请检查令牌权限或手机端局域网访问限制${extra}。`;
  }
  return null;
}
