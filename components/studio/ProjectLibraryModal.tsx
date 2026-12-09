import { Feather } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { SheetModal } from "@/components/ui/sheet-modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { ToastBanner } from "@/components/ui/toast-banner";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import { countProjectBlocks } from "@/lib/studio/block-editor";
import type { ProjectLibraryState } from "@/lib/studio/project-store";

export type ProjectLibraryModalProps = {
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

export function ProjectLibraryModal(props: ProjectLibraryModalProps) {
  if (!props.visible) return null;
  return <ProjectLibraryModalContent {...props} />;
}

function ProjectLibraryModalContent({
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
}: ProjectLibraryModalProps) {
  const [newName, setNewName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [localError, setLocalError] = useState("");

  const handleClose = () => {
    setConfirmDeleteId(null);
    setRenamingId(null);
    setLocalError("");
    onClose();
  };

  const handleSelect = (id: string) => {
    setConfirmDeleteId(null);
    setRenamingId(null);
    setLocalError("");
    onSelectProject(id);
    onClose();
  };

  const handleCreate = (kind: "blank" | "sample") => {
    setLocalError("");
    setConfirmDeleteId(null);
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

  const executeDelete = (id: string) => {
    setLocalError("");
    setConfirmDeleteId(null);
    setRenamingId(null);
    try {
      onDeleteProject(id);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "删除失败。");
    }
  };

  const isOnlyProject = library.projects.length <= 1;

  return (
    <SheetModal
      visible={visible}
      onClose={handleClose}
      eyebrow="LOCAL PROJECT LIBRARY"
      title={`本机项目库（${library.projects.length}）`}
      subtitle="保存在本机 AsyncStorage，项目相互隔离，不含 API Key 或 MCP Token。"
      scrollable
    >
      {corruptedError ? (
        <StudioCard
          tone="danger"
          eyebrow="STORAGE RECOVERY"
          title="检测到存储异常（未自动覆盖）"
          subtitle={corruptedError}
        >
          <View style={s.rowActions}>
            {hasBackup && onRestoreBackup ? (
              <StudioButton
                label="从备份恢复"
                variant="primary"
                size="sm"
                icon="rotate-ccw"
                onPress={onRestoreBackup}
              />
            ) : null}
            {onResetCorrupted ? (
              <StudioButton
                label="重置为默认示例"
                variant="danger"
                size="sm"
                icon="refresh-cw"
                onPress={onResetCorrupted}
              />
            ) : null}
          </View>
        </StudioCard>
      ) : null}

      {localError ? (
        <ToastBanner
          message={localError}
          tone="warn"
          onDismiss={() => setLocalError("")}
        />
      ) : null}

      <StudioCard tone="elevated" title="新建项目">
        <AppTextInput
          value={newName}
          onChangeText={setNewName}
          placeholder="输入新项目名称（留空则自动命名）"
          placeholderTextColor={STUDIO_COLORS.textMuted}
          returnKeyType="done"
          onSubmitEditing={() => handleCreate("blank")}
          style={s.input}
        />
        <View style={s.rowActions}>
          <StudioButton
            label="空白项目"
            variant="primary"
            size="sm"
            icon="plus"
            onPress={() => handleCreate("blank")}
          />
          <StudioButton
            label="从签到示例新建"
            variant="secondary"
            size="sm"
            icon="file-plus"
            onPress={() => handleCreate("sample")}
          />
        </View>
      </StudioCard>

      <View style={s.list}>
        {library.projects.map((item) => {
          const active = item.id === library.activeProjectId;
          const isRenaming = renamingId === item.id;
          const isConfirmingDelete = confirmDeleteId === item.id;
          const totalBlocks = countProjectBlocks(item);

          return (
            <View
              key={item.id}
              style={[s.projectCard, active && s.projectCardActive]}
            >
              <View style={s.projectHead}>
                <Pressable
                  onPress={() => {
                    if (!active) handleSelect(item.id);
                  }}
                  style={s.projectInfo}
                  accessibilityRole="button"
                  accessibilityLabel={active ? `当前项目 ${item.name}` : `切换到项目 ${item.name}`}
                >
                  <View style={s.titleRow}>
                    <AppText style={s.projectName} numberOfLines={1}>
                      {item.name}
                    </AppText>
                    {active ? <StatusBadge label="当前" tone="online" dot /> : null}
                  </View>
                  <View style={s.metaRow}>
                    <Feather name="layers" size={12} color={STUDIO_COLORS.textMuted} />
                    <AppText style={s.metaText} numberOfLines={1}>
                      {item.root.length} 顶层块 · 共 {totalBlocks} 块
                      {item.modules.length > 0 ? ` · ${item.modules.length} 模块` : ""}
                    </AppText>
                  </View>
                  <AppText style={s.projectId} numberOfLines={1}>
                    {item.id} · AutoJs6 {item.targetVersion}
                  </AppText>
                </Pressable>

                {!active ? (
                  <StudioButton
                    label="打开"
                    variant="secondary"
                    size="sm"
                    iconRight="arrow-up-right"
                    onPress={() => handleSelect(item.id)}
                  />
                ) : null}
              </View>

              {isRenaming ? (
                <View style={s.renameBox}>
                  <AppTextInput
                    value={renameText}
                    onChangeText={setRenameText}
                    placeholder="输入新名称"
                    placeholderTextColor={STUDIO_COLORS.textMuted}
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={() => submitRename(item.id)}
                    style={s.input}
                  />
                  <View style={s.rowActions}>
                    <StudioButton
                      label="保存名称"
                      variant="primary"
                      size="sm"
                      icon="check"
                      onPress={() => submitRename(item.id)}
                    />
                    <StudioButton
                      label="取消"
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        setRenamingId(null);
                        setRenameText("");
                      }}
                    />
                  </View>
                </View>
              ) : null}

              <View style={s.actionsFooter}>
                {isConfirmingDelete ? (
                  <View style={s.confirmRow}>
                    <StudioButton
                      label="确认删除？"
                      variant="danger"
                      size="sm"
                      icon="alert-triangle"
                      onPress={() => executeDelete(item.id)}
                    />
                    <StudioButton
                      label="取消"
                      variant="ghost"
                      size="sm"
                      onPress={() => setConfirmDeleteId(null)}
                    />
                  </View>
                ) : (
                  <>
                    <View style={s.rowActions}>
                      <StudioButton
                        label="重命名"
                        variant="ghost"
                        size="sm"
                        icon="edit-2"
                        onPress={() => {
                          setConfirmDeleteId(null);
                          setRenamingId(item.id);
                          setRenameText(item.name);
                        }}
                      />
                      <StudioButton
                        label="复制"
                        variant="ghost"
                        size="sm"
                        icon="copy"
                        onPress={() => {
                          setConfirmDeleteId(null);
                          onDuplicateProject(item.id);
                        }}
                      />
                    </View>
                    <StudioButton
                      label="删除"
                      variant="ghost"
                      size="sm"
                      icon="trash-2"
                      disabled={isOnlyProject}
                      accessibilityLabel={`删除项目 ${item.name}`}
                      onPress={() => {
                        setRenamingId(null);
                        setConfirmDeleteId(item.id);
                      }}
                    />
                  </>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </SheetModal>
  );
}

const s = StyleSheet.create({
  input: {
    minHeight: 44,
    backgroundColor: STUDIO_COLORS.bg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  rowActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  list: {
    gap: SPACE.md,
  },
  projectCard: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.lg,
    padding: SPACE.md,
    gap: SPACE.md,
  },
  projectCardActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    borderLeftWidth: 3,
    borderLeftColor: STUDIO_COLORS.accent,
  },
  projectHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  projectInfo: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flexWrap: "wrap",
  },
  projectName: {
    ...TYPO.cardTitle,
    color: STUDIO_COLORS.text,
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  metaText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    flexShrink: 1,
  },
  projectId: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
  renameBox: {
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  actionsFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  confirmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    flex: 1,
    justifyContent: "flex-end",
  },
});
