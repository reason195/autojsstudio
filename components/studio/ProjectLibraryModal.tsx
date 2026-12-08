import { useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { countProjectBlocks } from "@/lib/studio/block-editor";
import type { ProjectLibraryState } from "@/lib/studio/project-store";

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
  red: "#FF8379",
};

type Props = {
  visible: boolean;
  library: ProjectLibraryState;
  corruptedError?: string | null;
  hasBackup?: boolean;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onCreateProject: (kind: "blank" | "sample", name?: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onRestoreBackup?: () => void;
  onResetCorrupted?: () => void;
};

export function ProjectLibraryModal({
  visible,
  library,
  corruptedError,
  hasBackup,
  onClose,
  onSelectProject,
  onCreateProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onRestoreBackup,
  onResetCorrupted,
}: Props) {
  const [newName, setNewName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [localError, setLocalError] = useState("");

  if (!visible) return null;

  const handleCreate = (kind: "blank" | "sample") => {
    setLocalError("");
    try {
      onCreateProject(kind, newName.trim() || undefined);
      setNewName("");
      onClose();
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "创建项目失败。");
    }
  };

  const submitRename = (id: string) => {
    setLocalError("");
    try {
      onRenameProject(id, renameText);
      setRenamingId(null);
      setRenameText("");
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "重命名失败。");
    }
  };

  const confirmDelete = (id: string) => {
    setLocalError("");
    try {
      onDeleteProject(id);
      setConfirmDeleteId(null);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "删除失败。");
      setConfirmDeleteId(null);
    }
  };

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>LOCAL PROJECT LIBRARY</Text>
              <Text style={s.title}>本机项目库（{library.projects.length}）</Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="关闭项目库">
              <Text style={s.close}>×</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={s.scroll} contentContainerStyle={{ gap: 12 }}>
            <Text style={s.muted}>
              项目草稿保存在设备本机 AsyncStorage，不同项目相互隔离；不存储 API Key 或 MCP token，也不依赖云端登录。
            </Text>

            {corruptedError ? (
              <View style={[s.alert, { borderColor: C.red + "88" }]}>
                <Text style={[s.alertTitle, { color: C.red }]}>检测到存储异常（未自动覆盖）</Text>
                <Text style={s.muted}>{corruptedError}</Text>
                <View style={s.rowActions}>
                  {hasBackup && onRestoreBackup ? (
                    <TouchableOpacity onPress={onRestoreBackup} style={s.primaryBtn}>
                      <Text style={s.primaryBtnText}>从有效备份恢复</Text>
                    </TouchableOpacity>
                  ) : null}
                  {onResetCorrupted ? (
                    <TouchableOpacity onPress={onResetCorrupted} style={s.dangerBtn}>
                      <Text style={s.dangerBtnText}>重置为默认示例并覆盖</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            ) : null}

            {localError ? (
              <View style={[s.alert, { borderColor: C.orange + "88" }]}>
                <Text style={[s.muted, { color: C.orange }]}>{localError}</Text>
              </View>
            ) : null}

            <View style={s.card}>
              <Text style={s.label}>新建项目</Text>
              <TextInput
                value={newName}
                onChangeText={setNewName}
                placeholder="输入新项目名称（留空则自动命名）"
                placeholderTextColor="#65766E"
                style={s.input}
              />
              <View style={s.rowActions}>
                <TouchableOpacity onPress={() => handleCreate("blank")} style={s.primaryBtn}>
                  <Text style={s.primaryBtnText}>＋ 新建空白项目</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleCreate("sample")} style={s.outlineBtn}>
                  <Text style={s.outlineBtnText}>＋ 从签到示例新建</Text>
                </TouchableOpacity>
              </View>
            </View>

            {library.projects.map((item) => {
              const active = item.id === library.activeProjectId;
              const isRenaming = renamingId === item.id;
              const isConfirmingDelete = confirmDeleteId === item.id;
              const totalBlocks = countProjectBlocks(item);

              return (
                <View
                  key={item.id}
                  style={[s.projectCard, active && { borderColor: C.lime + "99" }]}
                >
                  <View style={s.rowBetween}>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={s.projectName}>
                        {item.name} {active ? "· 当前" : ""}
                      </Text>
                      <Text style={s.mono}>
                        {item.id} · 主流程 {item.root.length} 块（共 {totalBlocks} 块）
                      </Text>
                    </View>
                    {!active ? (
                      <TouchableOpacity
                        onPress={() => {
                          onSelectProject(item.id);
                          onClose();
                        }}
                        style={s.outlineBtn}
                      >
                        <Text style={s.outlineBtnText}>打开</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {isRenaming ? (
                    <View style={{ gap: 8, marginTop: 8 }}>
                      <TextInput
                        value={renameText}
                        onChangeText={setRenameText}
                        placeholder="输入新名称"
                        placeholderTextColor="#65766E"
                        style={s.input}
                      />
                      <View style={s.rowActions}>
                        <TouchableOpacity onPress={() => submitRename(item.id)} style={s.primaryBtn}>
                          <Text style={s.primaryBtnText}>保存名称</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setRenamingId(null);
                            setRenameText("");
                          }}
                          style={s.ghostBtn}
                        >
                          <Text style={s.ghostBtnText}>取消</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : null}

                  {isConfirmingDelete ? (
                    <View style={[s.alert, { borderColor: C.red + "88", marginTop: 8 }]}>
                      <Text style={[s.muted, { color: C.red }]}>
                        确认永久删除“{item.name}”？此操作不可撤销。
                      </Text>
                      <View style={s.rowActions}>
                        <TouchableOpacity onPress={() => confirmDelete(item.id)} style={s.dangerBtn}>
                          <Text style={s.dangerBtnText}>确认删除</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setConfirmDeleteId(null)}
                          style={s.ghostBtn}
                        >
                          <Text style={s.ghostBtnText}>取消</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <View style={[s.rowActions, { marginTop: 8 }]}>
                      <TouchableOpacity
                        onPress={() => {
                          setRenamingId(item.id);
                          setRenameText(item.name);
                          setConfirmDeleteId(null);
                        }}
                        style={s.ghostBtn}
                      >
                        <Text style={s.ghostBtnText}>重命名</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          onDuplicateProject(item.id);
                          setConfirmDeleteId(null);
                        }}
                        style={s.ghostBtn}
                      >
                        <Text style={s.ghostBtnText}>复制副本</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          setConfirmDeleteId(item.id);
                          setRenamingId(null);
                        }}
                        style={s.ghostBtn}
                      >
                        <Text style={[s.ghostBtnText, { color: C.red }]}>删除</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.75)",
  },
  sheet: {
    maxHeight: "88%",
    backgroundColor: C.panel,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: C.line,
    padding: 16,
  },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  eyebrow: { color: C.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginBottom: 4 },
  title: { color: C.text, fontSize: 17, fontWeight: "800" },
  close: { color: C.muted, fontSize: 24, paddingHorizontal: 6 },
  scroll: { flexGrow: 0 },
  muted: { color: C.muted, fontSize: 10, lineHeight: 15 },
  card: {
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  projectCard: {
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    padding: 12,
  },
  projectName: { color: C.text, fontSize: 13, fontWeight: "700" },
  mono: { color: C.muted, fontSize: 10, fontFamily: "monospace" },
  label: { color: C.muted, fontSize: 10, fontWeight: "700" },
  input: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: C.text,
    fontSize: 12,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  rowActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  primaryBtn: {
    backgroundColor: C.lime,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  primaryBtnText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  outlineBtn: {
    borderWidth: 1,
    borderColor: C.lime + "88",
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  outlineBtnText: { color: C.lime, fontSize: 10, fontWeight: "700" },
  ghostBtn: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  ghostBtnText: { color: C.muted, fontSize: 10, fontWeight: "700" },
  dangerBtn: {
    borderWidth: 1,
    borderColor: C.red + "99",
    backgroundColor: C.red + "18",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  dangerBtnText: { color: C.red, fontSize: 10, fontWeight: "800" },
  alert: {
    backgroundColor: C.bg,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  alertTitle: { fontSize: 11, fontWeight: "800" },
});
