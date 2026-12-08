import { useMemo, useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import type { Block, Project } from "@/lib/autojs/models";
import {
  CONTROL_FLOW_EDITABLE_BLOCK_TYPES,
  LINEAR_EDITABLE_BLOCK_TYPES,
  addBlockAtPath,
  countProjectBlocks,
  deleteBlockAtPath,
  describeBlock,
  duplicateBlockAtPath,
  getBlockMetadata,
  getBlocksAtPath,
  getPathBreadcrumbs,
  moveBlockAtPath,
  updateBlockParamsAtPath,
  type BlockListPath,
  type EditableBlockType,
} from "@/lib/studio/block-editor";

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
  project: Project;
  code: string;
  onChangeProject: (next: Project, notice?: string) => void;
  onOpenExport: () => void;
};

function BlockParamsModal({
  block,
  onClose,
  onSave,
}: {
  block: Block | null;
  onClose: () => void;
  onSave: (params: Record<string, string | number | boolean | undefined>) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    if (!block) return {};
    const meta = getBlockMetadata(block.type);
    const initial: Record<string, string> = {};
    for (const field of meta.fields) {
      const value = block.params?.[field.key];
      initial[field.key] = value === undefined ? "" : String(value);
    }
    return initial;
  });

  if (!block) return null;
  const meta = getBlockMetadata(block.type);

  const handleSave = () => {
    const nextParams: Record<string, string | number | undefined> = {};
    for (const field of meta.fields) {
      const raw = draft[field.key] ?? "";
      if (field.kind === "number") {
        if (raw.trim() !== "") {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) nextParams[field.key] = parsed;
        }
      } else {
        nextParams[field.key] = raw;
      }
    }
    onSave(nextParams);
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={s.modalBackdrop}>
        <View style={s.modalCard}>
          <View style={s.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={s.eyebrow}>BLOCK PARAMETERS</Text>
              <Text style={s.modalTitle}>{meta.title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="关闭参数编辑">
              <Text style={s.close}>×</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 10 }}>
            <Text style={s.mono}>ID: {block.id} · 类型: {block.type}</Text>
            {meta.fields.length === 0 ? (
              <Text style={s.muted}>此积木没有需要配置的参数。</Text>
            ) : (
              meta.fields.map((field) => (
                <View key={field.key} style={{ gap: 5 }}>
                  <Text style={s.fieldLabel}>{field.label}</Text>
                  <TextInput
                    value={draft[field.key] ?? ""}
                    onChangeText={(value) =>
                      setDraft((prev) => ({ ...prev, [field.key]: value }))
                    }
                    keyboardType={field.kind === "number" ? "numeric" : "default"}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder={field.placeholder}
                    placeholderTextColor="#65766E"
                    style={s.input}
                  />
                </View>
              ))
            )}
          </ScrollView>
          <View style={s.modalActions}>
            <TouchableOpacity onPress={onClose} style={s.ghostBtn}>
              <Text style={s.ghostBtnText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleSave} style={s.primaryBtn}>
              <Text style={s.primaryBtnText}>保存参数</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function BlockEditorSection({
  project,
  code,
  onChangeProject,
  onOpenExport,
}: Props) {
  const [path, setPath] = useState<BlockListPath>([]);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [readOnlyInspect, setReadOnlyInspect] = useState<Block | null>(null);

  const safePath = useMemo(() => {
    try {
      getBlocksAtPath(project, path);
      return path;
    } catch {
      return [];
    }
  }, [project, path]);

  const currentBlocks = useMemo(
    () => getBlocksAtPath(project, safePath),
    [project, safePath],
  );
  const breadcrumbs = useMemo(
    () => getPathBreadcrumbs(project, safePath),
    [project, safePath],
  );
  const totalBlocks = useMemo(() => countProjectBlocks(project), [project]);
  const editingBlock = useMemo(
    () => currentBlocks.find((b) => b.id === editingBlockId) ?? null,
    [currentBlocks, editingBlockId],
  );

  const addBlock = (type: EditableBlockType) => {
    const next = addBlockAtPath(project, safePath, type);
    onChangeProject(next, `已添加 ${getBlockMetadata(type).title}`);
  };

  const duplicateBlock = (id: string) => {
    const next = duplicateBlockAtPath(project, safePath, id);
    onChangeProject(next, "已复制积木。");
  };

  const deleteBlock = (id: string) => {
    const next = deleteBlockAtPath(project, safePath, id);
    onChangeProject(next, "已删除积木。");
  };

  const moveBlock = (id: string, direction: "up" | "down") => {
    const next = moveBlockAtPath(project, safePath, id, direction);
    onChangeProject(next);
  };

  return (
    <>
      <View style={s.sectionHead}>
        <View>
          <Text style={s.eyebrow}>BLOCK EDITOR</Text>
          <Text style={s.sectionTitle}>流程积木编辑</Text>
        </View>
        <Text style={s.muted}>
          主流程 · {project.root.length} 块（共 {totalBlocks} 块）
        </Text>
      </View>

      <View style={s.callout}>
        <Text style={s.calloutTitle}>Block DSL 编辑 + 实时代码预览</Text>
        <Text style={s.calloutText}>
          所有增删改排序作用于当前项目并立即刷新生成代码与静态诊断；文本 JavaScript 反向解析与真机运行尚未接入。插件/视觉/rawJs 块以只读形式保留，不会静默丢失。
        </Text>
      </View>

      <View style={s.breadcrumbs}>
        {breadcrumbs.map((crumb, index) => {
          const isLast = index === breadcrumbs.length - 1;
          return (
            <TouchableOpacity
              key={`${crumb.label}-${index}`}
              onPress={() => setPath(crumb.path)}
              style={[s.crumb, isLast && s.crumbActive]}
            >
              <Text style={[s.crumbText, isLast && s.crumbTextActive]}>
                {index > 0 ? `› ${crumb.label}` : crumb.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={s.card}>
        {currentBlocks.length === 0 ? (
          <Text style={s.muted}>当前流程槽位为空，请在下方点击任意积木添加。</Text>
        ) : (
          currentBlocks.map((block, index) => {
            const info = describeBlock(block);
            const meta = getBlockMetadata(block.type);
            const accent =
              meta.category === "control"
                ? C.cyan
                : meta.category === "readonly"
                  ? C.orange
                  : C.lime;

            return (
              <View key={block.id} style={s.blockItem}>
                <View style={s.blockTop}>
                  <View style={[s.blockIndex, { borderColor: accent + "66" }]}>
                    <Text style={{ color: accent, fontSize: 10, fontWeight: "800" }}>
                      {String(index + 1).padStart(2, "0")}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.blockTitle}>{info.title}</Text>
                    <Text style={s.blockDetail}>{info.detail}</Text>
                  </View>
                </View>

                {info.slots.length > 0 ? (
                  <View style={s.slotRow}>
                    {info.slots.map((slot) => (
                      <TouchableOpacity
                        key={slot}
                        onPress={() =>
                          setPath([...safePath, { blockId: block.id, slot }])
                        }
                        style={s.slotBtn}
                      >
                        <Text style={s.slotBtnText}>
                          进入 {slot}（{block[slot]?.length ?? 0}）→
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}

                <View style={s.actionRow}>
                  <TouchableOpacity
                    disabled={index === 0}
                    onPress={() => moveBlock(block.id, "up")}
                    style={[s.miniBtn, index === 0 && s.miniBtnDisabled]}
                  >
                    <Text style={s.miniBtnText}>↑</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={index === currentBlocks.length - 1}
                    onPress={() => moveBlock(block.id, "down")}
                    style={[
                      s.miniBtn,
                      index === currentBlocks.length - 1 && s.miniBtnDisabled,
                    ]}
                  >
                    <Text style={s.miniBtnText}>↓</Text>
                  </TouchableOpacity>
                  {info.editable ? (
                    <TouchableOpacity
                      onPress={() => setEditingBlockId(block.id)}
                      style={s.miniBtn}
                    >
                      <Text style={[s.miniBtnText, { color: C.lime }]}>
                        {meta.fields.length ? "编辑参数" : "查看"}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={() => setReadOnlyInspect(block)}
                      style={s.miniBtn}
                    >
                      <Text style={[s.miniBtnText, { color: C.orange }]}>只读详情</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={() => duplicateBlock(block.id)}
                    style={s.miniBtn}
                  >
                    <Text style={s.miniBtnText}>复制</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => deleteBlock(block.id)}
                    style={s.miniBtn}
                  >
                    <Text style={[s.miniBtnText, { color: C.red }]}>删除</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </View>

      <View style={s.sectionHead}>
        <View>
          <Text style={s.eyebrow}>ADD LINEAR BLOCK</Text>
          <Text style={s.sectionTitle}>添加基础积木</Text>
        </View>
      </View>
      <View style={s.catalog}>
        {LINEAR_EDITABLE_BLOCK_TYPES.map((type) => {
          const meta = getBlockMetadata(type);
          return (
            <TouchableOpacity
              key={type}
              onPress={() => addBlock(type)}
              style={s.catalogItem}
            >
              <Text style={s.catalogPlus}>＋</Text>
              <Text style={s.catalogText}>{meta.title}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={s.sectionHead}>
        <View>
          <Text style={s.eyebrow}>NESTED CONTROL FLOW</Text>
          <Text style={s.sectionTitle}>添加嵌套控制流</Text>
        </View>
      </View>
      <View style={s.catalog}>
        {CONTROL_FLOW_EDITABLE_BLOCK_TYPES.map((type) => {
          const meta = getBlockMetadata(type);
          return (
            <TouchableOpacity
              key={type}
              onPress={() => addBlock(type)}
              style={s.catalogItem}
            >
              <Text style={[s.catalogPlus, { color: C.cyan }]}>＋</Text>
              <Text style={s.catalogText}>{meta.title}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={s.card}>
        <View style={s.rowBetween}>
          <Text style={s.eyebrow}>JAVASCRIPT PREVIEW（未运行）</Text>
          <TouchableOpacity onPress={onOpenExport}>
            <Text style={{ color: C.lime, fontSize: 11, fontWeight: "700" }}>
              复制 / 分享脚本 ↗
            </Text>
          </TouchableOpacity>
        </View>
        <Text style={s.codeText}>{code}</Text>
      </View>

      {editingBlock ? (
        <BlockParamsModal
          key={editingBlock.id}
          block={editingBlock}
          onClose={() => setEditingBlockId(null)}
          onSave={(params) => {
            const next = updateBlockParamsAtPath(
              project,
              safePath,
              editingBlock.id,
              params,
            );
            onChangeProject(next, "积木参数已更新。");
            setEditingBlockId(null);
          }}
        />
      ) : null}

      {readOnlyInspect ? (
        <Modal
          transparent
          animationType="fade"
          visible
          onRequestClose={() => setReadOnlyInspect(null)}
        >
          <View style={s.modalBackdrop}>
            <View style={s.modalCard}>
              <View style={s.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={s.eyebrow}>READ-ONLY PRESERVED BLOCK</Text>
                  <Text style={s.modalTitle}>
                    {getBlockMetadata(readOnlyInspect.type).title}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setReadOnlyInspect(null)}>
                  <Text style={s.close}>×</Text>
                </TouchableOpacity>
              </View>
              <Text style={s.muted}>
                此插件/视觉/原始脚本积木以只读方式保留，编辑其他积木或保存项目时不会丢失其参数。
              </Text>
              <ScrollView style={{ maxHeight: 260, marginTop: 10 }}>
                <Text selectable style={s.codeText}>
                  {JSON.stringify(readOnlyInspect, null, 2)}
                </Text>
              </ScrollView>
              <View style={s.modalActions}>
                <TouchableOpacity
                  onPress={() => setReadOnlyInspect(null)}
                  style={s.primaryBtn}
                >
                  <Text style={s.primaryBtnText}>知道了</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  sectionHead: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  eyebrow: {
    color: C.cyan,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginBottom: 4,
  },
  sectionTitle: { color: C.text, fontWeight: "700", fontSize: 18 },
  muted: { color: C.muted, fontSize: 10, lineHeight: 15 },
  callout: {
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    padding: 13,
  },
  calloutTitle: { color: C.lime, fontWeight: "700", fontSize: 12 },
  calloutText: { color: C.muted, fontSize: 11, lineHeight: 17, marginTop: 5 },
  breadcrumbs: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  crumb: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: C.panel,
  },
  crumbActive: { borderColor: C.lime + "88", backgroundColor: C.panel2 },
  crumbText: { color: C.muted, fontSize: 10 },
  crumbTextActive: { color: C.lime, fontWeight: "700" },
  card: {
    backgroundColor: C.panel,
    borderColor: C.line,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  blockItem: {
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    paddingBottom: 11,
    gap: 8,
  },
  blockTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  blockIndex: {
    width: 29,
    height: 29,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  blockTitle: { color: C.text, fontSize: 12, fontWeight: "700" },
  blockDetail: { color: C.muted, fontSize: 10, marginTop: 2 },
  slotRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingLeft: 39 },
  slotBtn: {
    borderWidth: 1,
    borderColor: C.cyan + "66",
    backgroundColor: C.cyan + "12",
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  slotBtnText: { color: C.cyan, fontSize: 10, fontWeight: "700" },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingLeft: 39 },
  miniBtn: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: C.bg,
  },
  miniBtnDisabled: { opacity: 0.35 },
  miniBtnText: { color: C.muted, fontSize: 10, fontWeight: "700" },
  catalog: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  catalogItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 9,
    backgroundColor: C.panel,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  catalogPlus: { color: C.lime, fontWeight: "800" },
  catalogText: { color: C.text, fontSize: 10 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  codeText: {
    color: "#B9C8BE",
    fontFamily: "monospace",
    fontSize: 9,
    lineHeight: 15,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
    backgroundColor: "rgba(0,0,0,0.78)",
  },
  modalCard: {
    width: "100%",
    maxWidth: 520,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    padding: 15,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  modalTitle: { color: C.text, fontSize: 16, fontWeight: "800" },
  close: { color: C.muted, fontSize: 24, paddingHorizontal: 6 },
  mono: { color: C.muted, fontSize: 10, fontFamily: "monospace" },
  fieldLabel: { color: C.muted, fontSize: 10, fontWeight: "700" },
  input: {
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 9,
    color: C.text,
    fontSize: 12,
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 12,
  },
  primaryBtn: {
    backgroundColor: C.lime,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primaryBtnText: { color: C.bg, fontSize: 10, fontWeight: "800" },
  ghostBtn: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  ghostBtnText: { color: C.muted, fontSize: 10, fontWeight: "700" },
});
