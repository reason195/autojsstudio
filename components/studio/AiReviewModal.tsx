import { useMemo } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { generateCode } from "@/lib/autojs/codegen";
import {
  summarizeProjectDiff,
  type AiCandidateReview,
} from "@/lib/studio/ai-rewrite-state";

const C = {
  bg: "#09100E",
  panel: "#111B18",
  panel2: "#17231F",
  line: "#263630",
  lime: "#C6F36A",
  text: "#F2F5EF",
  muted: "#96A69D",
  cyan: "#79D6C8",
};

type Props = {
  candidate: AiCandidateReview | null;
  onDiscard: () => void;
  onAccept: () => void;
};

export function AiReviewModal({ candidate, onDiscard, onAccept }: Props) {
  const diff = useMemo(
    () =>
      candidate
        ? summarizeProjectDiff(candidate.beforeProject, candidate.candidateProject)
        : null,
    [candidate],
  );
  const candidateCode = useMemo(
    () => (candidate ? generateCode(candidate.candidateProject) : ""),
    [candidate],
  );

  if (!candidate || !diff) return null;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onDiscard}>
      <View style={s.backdrop}>
        <View style={s.card}>
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>REVIEW AI REWRITE CANDIDATE</Text>
              <Text style={s.title}>审阅 AI 改写候选</Text>
            </View>
            <TouchableOpacity onPress={onDiscard} accessibilityLabel="放弃改写">
              <Text style={s.close}>×</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={s.scroll} contentContainerStyle={{ gap: 10 }}>
            <View style={s.box}>
              <Text style={s.label}>AI 改写摘要（已通过 Block DSL 安全校验）</Text>
              <Text style={s.summary}>{candidate.summary}</Text>
            </View>

            <View style={s.box}>
              <Text style={s.label}>改动对比（项目：{candidate.beforeProject.name}）</Text>
              <Text style={s.muted}>
                改写前：主流程 {diff.beforeRootCount} 块（共 {diff.beforeTotalCount} 块） ·{" "}
                {diff.beforeTypes.join(" → ") || "空"}
              </Text>
              <Text style={[s.muted, { color: C.lime }]}>
                改写后：主流程 {diff.afterRootCount} 块（共 {diff.afterTotalCount} 块） ·{" "}
                {diff.afterTypes.join(" → ") || "空"}
              </Text>
            </View>

            <View style={s.box}>
              <Text style={s.label}>候选生成代码预览（未应用、未运行）</Text>
              <Text selectable style={s.codeText}>
                {candidateCode}
              </Text>
            </View>
          </ScrollView>

          <View style={s.actions}>
            <TouchableOpacity onPress={onDiscard} style={s.cancelBtn}>
              <Text style={s.cancelText}>放弃，保留原项目</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onAccept} style={s.confirmBtn}>
              <Text style={s.confirmText}>接受并更新当前项目</Text>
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
  scroll: { flexGrow: 0, maxHeight: 420 },
  box: {
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  label: { color: C.cyan, fontSize: 9, fontWeight: "800" },
  summary: { color: C.text, fontSize: 12, lineHeight: 18 },
  muted: { color: C.muted, fontSize: 10, lineHeight: 16 },
  codeText: { color: "#B9C8BE", fontFamily: "monospace", fontSize: 9, lineHeight: 15 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  cancelBtn: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  cancelText: { color: C.muted, fontSize: 10, fontWeight: "700" },
  confirmBtn: {
    backgroundColor: C.lime,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  confirmText: { color: C.bg, fontSize: 10, fontWeight: "800" },
});
