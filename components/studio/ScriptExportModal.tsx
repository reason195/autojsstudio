import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { SheetModal } from "@/components/ui/sheet-modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { ToastBanner, type ToastTone } from "@/components/ui/toast-banner";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { Project } from "@/lib/autojs/models";
import { saveScriptToDevice } from "@/lib/mcp/device-actions";
import type { McpSession } from "@/lib/mcp/session";
import { copyTextToClipboard } from "@/lib/studio/clipboard";
import { buildExportScriptPayload } from "@/lib/studio/export-script";

export type ScriptExportModalProps = {
  visible: boolean;
  project: Project;
  code: string;
  onClose: () => void;
  onExportNotice?: (message: string) => void;
  onRunOnDevice?: () => void;
  canRunOnDevice?: boolean;
  runningOnDevice?: boolean;
  session?: McpSession | null;
  onSaveToDevice?: (filename: string, code: string) => void | Promise<void>;
  canSaveToDevice?: boolean;
  savingToDevice?: boolean;
  diagnosticErrorCount?: number;
  diagnosticWarnCount?: number;
};

type ExportViewMode = "annotated" | "pure";

export function ScriptExportModal(props: ScriptExportModalProps) {
  if (!props.visible) return null;
  return <ScriptExportModalContent {...props} />;
}

function ScriptExportModalContent({
  visible,
  project,
  code,
  onClose,
  onExportNotice,
  onRunOnDevice,
  canRunOnDevice = false,
  runningOnDevice = false,
  session,
  onSaveToDevice,
  canSaveToDevice,
  savingToDevice = false,
  diagnosticErrorCount = 0,
  diagnosticWarnCount = 0,
}: ScriptExportModalProps) {
  const [viewMode, setViewMode] = useState<ExportViewMode>("annotated");
  const [status, setStatus] = useState("");
  const [statusTone, setStatusTone] = useState<ToastTone>("info");
  const [internalSaving, setInternalSaving] = useState(false);

  const payload = useMemo(() => buildExportScriptPayload(project, code), [project, code]);

  const activeScript = viewMode === "annotated" ? payload.annotatedScript : payload.previewCode;
  const activeLabel = viewMode === "annotated" ? "含标注脚本" : "纯代码";
  const lines = useMemo(() => activeScript.split("\n"), [activeScript]);

  const copyScript = async (text: string, label: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      const msg = `已复制${label}（${payload.filename}）。`;
      setStatus(msg);
      setStatusTone("success");
      onExportNotice?.(msg);
      return;
    }
    setStatus("当前环境无法写入系统剪贴板；请长按下方代码区手动复制，或使用系统分享。");
    setStatusTone("warn");
  };

  const shareScript = async () => {
    try {
      const result = await Share.share({
        title: payload.filename,
        message: activeScript,
      });
      if (result.action === Share.sharedAction) {
        onExportNotice?.(`已发起系统分享：${payload.filename}（未经设备验证）。`);
        onClose();
      } else {
        setStatus("已取消分享；当前项目未更改。");
        setStatusTone("info");
      }
    } catch {
      setStatus("系统分享未完成；当前项目未更改。");
      setStatusTone("warn");
    }
  };

  const downloadOnWeb = () => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    try {
      const blob = new Blob([activeScript], {
        type: "text/javascript;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = payload.filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      const msg = `已下载 ${payload.filename}。`;
      setStatus(msg);
      setStatusTone("success");
      onExportNotice?.(msg);
    } catch {
      setStatus("浏览器下载未完成；可直接复制上方脚本。");
      setStatusTone("warn");
    }
  };

  const saveToDevice = async () => {
    if (onSaveToDevice) {
      setInternalSaving(true);
      try {
        await onSaveToDevice(payload.filename, activeScript);
      } finally {
        setInternalSaving(false);
      }
      return;
    }
    if (!session) {
      setStatus("请先连接 AutoJs6 设备后再保存到手机。");
      setStatusTone("warn");
      return;
    }
    setInternalSaving(true);
    try {
      const res = await saveScriptToDevice(session, payload.filename, activeScript);
      setStatus(res.message);
      setStatusTone(res.ok ? "success" : "error");
      if (res.ok) onExportNotice?.(res.message);
    } finally {
      setInternalSaving(false);
    }
  };

  const hasFilesWrite = Boolean(
    session?.tools.some((tool) => tool.name.toLowerCase() === "files_write"),
  );
  const saveEnabled = canSaveToDevice ?? Boolean(onSaveToDevice || hasFilesWrite);
  const isSaving = savingToDevice || internalSaving;

  const hasErrors = diagnosticErrorCount > 0;
  const hasWarnings = diagnosticWarnCount > 0;

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      eyebrow="EXPORT SCRIPT"
      title={payload.filename}
      subtitle={`项目：${payload.projectName}`}
      headerRight={
        <StatusBadge
          label={hasErrors ? `${diagnosticErrorCount} 错误` : `${lines.length} 行`}
          tone={hasErrors ? "error" : hasWarnings ? "warn" : "neutral"}
          icon={hasErrors ? "alert-circle" : "file-text"}
        />
      }
      maxWidth={640}
      footer={
        <View style={s.footerActions}>
          <StudioButton
            label={`复制${activeLabel}`}
            variant="secondary"
            size="sm"
            icon="copy"
            onPress={() => void copyScript(activeScript, activeLabel)}
          />
          {Platform.OS === "web" ? (
            <StudioButton
              label="下载 .js"
              variant="secondary"
              size="sm"
              icon="download"
              onPress={downloadOnWeb}
            />
          ) : null}
          <StudioButton
            label="保存到手机 AutoJs6"
            variant="secondary"
            size="sm"
            icon="smartphone"
            disabled={!saveEnabled}
            loading={isSaving}
            onPress={() => void saveToDevice()}
          />
          <StudioButton
            label="系统分享"
            variant={onRunOnDevice ? "secondary" : "primary"}
            size="sm"
            icon="share-2"
            onPress={() => void shareScript()}
          />
          {onRunOnDevice ? (
            <StudioButton
              label="真机试跑"
              variant="primary"
              size="sm"
              icon="play"
              disabled={!canRunOnDevice}
              loading={runningOnDevice}
              onPress={onRunOnDevice}
            />
          ) : null}
        </View>
      }
    >
      <View style={[s.noticeStrip, hasErrors ? s.noticeStripError : s.noticeStripWarn]}>
        <Feather
          name={hasErrors ? "alert-circle" : "alert-triangle"}
          size={15}
          color={hasErrors ? STUDIO_COLORS.danger : STUDIO_COLORS.warn}
          style={s.noticeIcon}
        />
        <AppText style={s.noticeText}>
          {hasErrors
            ? `静态诊断存在 ${diagnosticErrorCount} 项错误${hasWarnings ? `、${diagnosticWarnCount} 项警告` : ""}；${payload.disclaimer}`
            : hasWarnings
              ? `静态诊断存在 ${diagnosticWarnCount} 项警告；${payload.disclaimer}`
              : payload.disclaimer}
        </AppText>
      </View>

      <View style={s.codeToolbar}>
        <View style={s.segment}>
          <Pressable
            onPress={() => setViewMode("annotated")}
            accessibilityRole="button"
            accessibilityState={{ selected: viewMode === "annotated" }}
            style={[s.segmentBtn, viewMode === "annotated" && s.segmentBtnActive]}
          >
            <AppText style={[s.segmentText, viewMode === "annotated" && s.segmentTextActive]}>
              含验证标注
            </AppText>
          </Pressable>
          <Pressable
            onPress={() => setViewMode("pure")}
            accessibilityRole="button"
            accessibilityState={{ selected: viewMode === "pure" }}
            style={[s.segmentBtn, viewMode === "pure" && s.segmentBtnActive]}
          >
            <AppText style={[s.segmentText, viewMode === "pure" && s.segmentTextActive]}>
              仅纯代码
            </AppText>
          </Pressable>
        </View>
        <AppText style={s.lineCount}>{lines.length} 行 · JS</AppText>
      </View>

      <View style={s.codeFrame}>
        <ScrollView style={s.codeScroll} contentContainerStyle={s.codeContent} nestedScrollEnabled>
          <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}>
            <View style={s.codeGrid}>
              <View style={s.gutter}>
                {lines.map((_line, index) => (
                  <AppText key={`ln-${index}`} style={s.lineNumber}>
                    {index + 1}
                  </AppText>
                ))}
              </View>
              <AppText selectable style={s.codeText}>
                {activeScript}
              </AppText>
            </View>
          </ScrollView>
        </ScrollView>
      </View>

      {status ? (
        <ToastBanner message={status} tone={statusTone} onDismiss={() => setStatus("")} />
      ) : null}
    </SheetModal>
  );
}

const s = StyleSheet.create({
  noticeStrip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
  },
  noticeStripWarn: {
    backgroundColor: STUDIO_COLORS.warnSoft,
    borderColor: STUDIO_COLORS.warnBorder,
  },
  noticeStripError: {
    backgroundColor: STUDIO_COLORS.dangerSoft,
    borderColor: STUDIO_COLORS.dangerBorder,
  },
  noticeIcon: {
    marginTop: 2,
    flexShrink: 0,
  },
  noticeText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.text,
    lineHeight: 17,
    flex: 1,
  },
  codeToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  segment: {
    flexDirection: "row",
    backgroundColor: STUDIO_COLORS.bg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  segmentBtnActive: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  segmentText: {
    ...TYPO.caption,
    fontWeight: "600",
    color: STUDIO_COLORS.textSecondary,
  },
  segmentTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  lineCount: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
  codeFrame: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    overflow: "hidden",
  },
  codeScroll: {
    maxHeight: 300,
  },
  codeContent: {
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.sm,
  },
  codeGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.md,
  },
  gutter: {
    minWidth: 28,
    alignItems: "flex-end",
    paddingRight: SPACE.sm,
    borderRightWidth: 1,
    borderRightColor: STUDIO_COLORS.border,
  },
  lineNumber: {
    ...TYPO.code,
    color: STUDIO_COLORS.textMuted,
    textAlign: "right",
  },
  codeText: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
    paddingRight: SPACE.md,
  },
  footerActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: SPACE.sm,
  },
});
