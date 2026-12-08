import { useMemo, useState } from "react";
import {
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import type { Project } from "@/lib/autojs/models";
import { buildExportScriptPayload } from "@/lib/studio/export-script";

const C = {
  bg: "#09100E",
  panel: "#111B18",
  panel2: "#17231F",
  line: "#263630",
  lime: "#C6F36A",
  text: "#F2F5EF",
  muted: "#96A69D",
  cyan: "#79D6C8",
  orange: "#F3B66D",
};

type Props = {
  visible: boolean;
  project: Project;
  code: string;
  onClose: () => void;
  onExportNotice?: (message: string) => void;
};

export function ScriptExportModal({
  visible,
  project,
  code,
  onClose,
  onExportNotice,
}: Props) {
  const [status, setStatus] = useState("");
  const payload = useMemo(
    () => buildExportScriptPayload(project, code),
    [project, code],
  );

  if (!visible) return null;

  const copyText = async (text: string, label: string) => {
    try {
      const clipboard = (globalThis as { navigator?: { clipboard?: { writeText?: (v: string) => Promise<void> } } })
        ?.navigator?.clipboard;
      if (clipboard?.writeText) {
        await clipboard.writeText(text);
        const msg = `已复制${label}（${payload.filename}）。`;
        setStatus(msg);
        onExportNotice?.(msg);
        return;
      }
      setStatus("当前环境未提供系统剪贴板写入接口；可直接长按下方脚本文本框全选复制，或使用系统分享。");
    } catch {
      setStatus("复制失败；请使用下方可选中文本框手动复制或系统分享。");
    }
  };

  const shareScript = async () => {
    try {
      const result = await Share.share({
        title: payload.filename,
        message: payload.annotatedScript,
      });
      if (result.action === Share.sharedAction) {
        onExportNotice?.(`已发起系统分享：${payload.filename}（未经设备验证）。`);
        onClose();
      } else {
        setStatus("已取消分享；当前项目未更改。");
      }
    } catch {
      setStatus("系统分享未完成；当前项目未更改。");
    }
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.card}>
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>EXPORT SCRIPT PREVIEW</Text>
              <Text style={s.title}>导出脚本 · {payload.filename}</Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="关闭导出">
              <Text style={s.close}>×</Text>
            </TouchableOpacity>
          </View>

          <View style={s.noticeBox}>
            <Text style={s.noticeTitle}>项目：{payload.projectName}</Text>
            <Text style={s.noticeText}>{payload.disclaimer}</Text>
          </View>

          <ScrollView style={s.codeScroll}>
            <Text selectable style={s.codeText}>
              {payload.annotatedScript}
            </Text>
          </ScrollView>

          {status ? <Text style={s.status}>{status}</Text> : null}

          <View style={s.actions}>
            <TouchableOpacity
              onPress={() => copyText(payload.annotatedScript, "含标注脚本")}
              style={s.outlineBtn}
            >
              <Text style={s.outlineBtnText}>复制（含验证标注）</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => copyText(payload.previewCode, "纯预览脚本")}
              style={s.outlineBtn}
            >
              <Text style={s.outlineBtnText}>仅复制纯代码</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={shareScript} style={s.primaryBtn}>
              <Text style={s.primaryBtnText}>系统分享 ↗</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 14,
    backgroundColor: "rgba(0,0,0,0.78)",
  },
  card: {
    width: "100%",
    maxWidth: 580,
    maxHeight: "90%",
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    padding: 15,
    gap: 10,
  },
  header: { flexDirection: "row", alignItems: "center" },
  eyebrow: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginBottom: 4 },
  title: { color: C.text, fontSize: 16, fontWeight: "800" },
  close: { color: C.muted, fontSize: 24, paddingHorizontal: 6 },
  noticeBox: {
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.orange + "66",
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  noticeTitle: { color: C.orange, fontSize: 11, fontWeight: "800" },
  noticeText: { color: C.muted, fontSize: 10, lineHeight: 15 },
  codeScroll: {
    maxHeight: 280,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 10,
    padding: 10,
  },
  codeText: { color: "#B9C8BE", fontFamily: "monospace", fontSize: 9, lineHeight: 15 },
  status: { color: C.lime, fontSize: 10, lineHeight: 15 },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 },
  outlineBtn: {
    borderWidth: 1,
    borderColor: C.lime + "88",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  outlineBtnText: { color: C.lime, fontSize: 10, fontWeight: "700" },
  primaryBtn: {
    backgroundColor: C.lime,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primaryBtnText: { color: C.bg, fontSize: 10, fontWeight: "800" },
});
