import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";

import { AppText, AppTextInput } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import { SheetModal } from "@/components/ui/sheet-modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton, type FeatherIconName } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import {
  LAYOUT,
  MONO_FONT,
  RADIUS,
  SPACE,
  STUDIO_COLORS,
  TYPO,
  getBlockCategoryColor,
} from "@/constants/studio-theme";
import type { BlockLineRange } from "@/lib/autojs/codegen";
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

export type DeviceRunResult = {
  ok: boolean;
  text: string;
  elapsedMs?: number;
};

export type BlockEditorSectionProps = {
  project: Project;
  code: string;
  blockRanges?: Record<string, BlockLineRange>;
  focusedBlockId?: string | null;
  onSelectBlock?: (blockId: string | null) => void;
  onChangeProject: (next: Project, notice?: string) => void;
  onOpenExport: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canRunOnDevice?: boolean;
  runningOnDevice?: boolean;
  onRunOnDevice?: () => void;
  deviceRunResult?: DeviceRunResult | null;
  hasErrorDiagnostics?: boolean;
};

const QUICK_ADD_CHIPS: readonly {
  type: EditableBlockType;
  label: string;
  icon: FeatherIconName;
}[] = [
  { type: "clickSelector", label: "点击控件", icon: "mouse-pointer" },
  { type: "sleep", label: "延时", icon: "clock" },
  { type: "inputText", label: "输入", icon: "type" },
  { type: "back", label: "返回", icon: "corner-up-left" },
];

const ALL_ADDABLE_TYPES: readonly EditableBlockType[] = [
  ...LINEAR_EDITABLE_BLOCK_TYPES,
  ...CONTROL_FLOW_EDITABLE_BLOCK_TYPES,
];

function findBlockPathInTree(
  blocks: Block[],
  targetId: string,
  prefix: BlockListPath = [],
): BlockListPath | null {
  for (const block of blocks) {
    if (block.id === targetId) return prefix;
    for (const slot of ["body", "else", "catch"] as const) {
      const children = block[slot];
      if (!children?.length) continue;
      const found = findBlockPathInTree(children, targetId, [
        ...prefix,
        { blockId: block.id, slot },
      ]);
      if (found) return found;
    }
  }
  return null;
}

function BlockParamsModal({
  block,
  onClose,
  onSave,
}: {
  block: Block;
  onClose: () => void;
  onSave: (params: Record<string, string | number | boolean | undefined>) => void;
}) {
  const meta = getBlockMetadata(block.type);
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of meta.fields) {
      const value = block.params?.[field.key];
      initial[field.key] = value === undefined ? "" : String(value);
    }
    return initial;
  });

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
    <SheetModal
      visible
      onClose={onClose}
      eyebrow="BLOCK PARAMETERS"
      title={meta.title}
      subtitle={`ID: ${block.id} · ${block.type}`}
      scrollable
      footer={
        <View style={s.modalFooter}>
          <StudioButton variant="ghost" size="md" label="取消" onPress={onClose} />
          <StudioButton
            variant="primary"
            size="md"
            icon="check"
            label="保存参数"
            onPress={handleSave}
          />
        </View>
      }
    >
      {meta.fields.length === 0 ? (
        <AppText style={s.mutedText}>此积木没有可配置参数。</AppText>
      ) : (
        meta.fields.map((field) => (
          <View key={field.key} style={s.fieldGroup}>
            <AppText style={s.fieldLabel}>{field.label}</AppText>
            <AppTextInput
              value={draft[field.key] ?? ""}
              onChangeText={(value) =>
                setDraft((prev) => ({ ...prev, [field.key]: value }))
              }
              keyboardType={field.kind === "number" ? "numeric" : "default"}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={field.placeholder}
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.input}
            />
          </View>
        ))
      )}
    </SheetModal>
  );
}

function InsertBlockModal({
  insertAfterTitle,
  onClose,
  onPick,
}: {
  insertAfterTitle: string;
  onClose: () => void;
  onPick: (type: EditableBlockType) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_ADDABLE_TYPES;
    return ALL_ADDABLE_TYPES.filter((type) => {
      const meta = getBlockMetadata(type);
      return (
        type.toLowerCase().includes(q) ||
        meta.title.toLowerCase().includes(q) ||
        meta.subtitle.toLowerCase().includes(q)
      );
    });
  }, [query]);

  return (
    <SheetModal
      visible
      onClose={onClose}
      eyebrow="INSERT BLOCK"
      title="在下方插入积木"
      subtitle={`插入位置：「${insertAfterTitle}」之后`}
      scrollable
    >
      <View style={s.quickRow}>
        {QUICK_ADD_CHIPS.map((chip) => (
          <StudioButton
            key={chip.type}
            variant="secondary"
            size="sm"
            icon={chip.icon}
            label={chip.label}
            onPress={() => onPick(chip.type)}
          />
        ))}
      </View>

      <AppTextInput
        value={query}
        onChangeText={setQuery}
        placeholder="搜索全部 18 种积木…"
        placeholderTextColor={STUDIO_COLORS.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={s.input}
      />

      <View style={s.insertList}>
        {filtered.map((type) => {
          const meta = getBlockMetadata(type);
          const tone = getBlockCategoryColor(meta.category);
          return (
            <Pressable
              key={type}
              onPress={() => onPick(type)}
              style={({ pressed }) => [s.insertOption, pressed && s.insertOptionPressed]}
            >
              <View style={[s.insertDot, { backgroundColor: tone.color }]} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText style={s.insertTitle} numberOfLines={1}>
                  {meta.title}
                </AppText>
                <AppText style={s.insertSub} numberOfLines={1}>
                  {meta.subtitle}
                </AppText>
              </View>
              <AppText style={s.insertTypeTag}>{type}</AppText>
            </Pressable>
          );
        })}
      </View>
    </SheetModal>
  );
}

export function BlockEditorSection({
  project,
  code,
  blockRanges,
  focusedBlockId,
  onSelectBlock,
  onChangeProject,
  onOpenExport,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  canRunOnDevice = false,
  runningOnDevice = false,
  onRunOnDevice,
  deviceRunResult,
  hasErrorDiagnostics = false,
}: BlockEditorSectionProps) {
  const { width } = useWindowDimensions();
  const isWide = width >= LAYOUT.wideBreakpoint;

  const [path, setPath] = useState<BlockListPath>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(focusedBlockId ?? null);
  const [lastFocusedProp, setLastFocusedProp] = useState<string | null>(focusedBlockId ?? null);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [readOnlyInspect, setReadOnlyInspect] = useState<Block | null>(null);
  const [insertTarget, setInsertTarget] = useState<{ index: number; title: string } | null>(null);

  const normalizedFocus = focusedBlockId ?? null;
  if (normalizedFocus !== lastFocusedProp) {
    setLastFocusedProp(normalizedFocus);
    if (normalizedFocus) {
      const foundPath = findBlockPathInTree(project.root, normalizedFocus);
      if (foundPath) {
        setPath(foundPath);
      }
      setSelectedBlockId(normalizedFocus);
    }
  }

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

  const allBlockOptions = useMemo(
    () =>
      ALL_ADDABLE_TYPES.map((type) => {
        const meta = getBlockMetadata(type);
        return { value: type, label: meta.title, description: meta.subtitle };
      }),
    [],
  );

  const codeLines = useMemo(() => code.split("\n"), [code]);
  const activeRange =
    selectedBlockId && blockRanges ? blockRanges[selectedBlockId] : undefined;

  const handleSelectBlock = (blockId: string | null) => {
    setSelectedBlockId(blockId);
    onSelectBlock?.(blockId);
  };

  const addBlock = (type: EditableBlockType, insertIndex?: number) => {
    const next = addBlockAtPath(project, safePath, type, insertIndex);
    const nextList = getBlocksAtPath(next, safePath);
    const added =
      insertIndex === undefined ? nextList[nextList.length - 1] : nextList[insertIndex];
    if (added) handleSelectBlock(added.id);
    onChangeProject(next, `已添加 ${getBlockMetadata(type).title}`);
  };

  const duplicateBlock = (id: string) => {
    const next = duplicateBlockAtPath(project, safePath, id);
    onChangeProject(next, "已复制积木。");
  };

  const deleteBlock = (id: string) => {
    const next = deleteBlockAtPath(project, safePath, id);
    if (selectedBlockId === id) handleSelectBlock(null);
    onChangeProject(next, "已删除积木（可撤销）。");
  };

  const moveBlock = (id: string, direction: "up" | "down") => {
    const next = moveBlockAtPath(project, safePath, id, direction);
    handleSelectBlock(id);
    onChangeProject(next);
  };

  const handleBlockBodyPress = (block: Block) => {
    const meta = getBlockMetadata(block.type);
    handleSelectBlock(block.id);
    if (meta.editable) {
      if (meta.fields.length > 0) {
        setEditingBlockId(block.id);
      }
    } else {
      setReadOnlyInspect(block);
    }
  };

  const editorColumn = (
    <View style={[s.column, isWide && s.leftColumn]}>
      <StudioCard
        eyebrow="BLOCK EDITOR"
        title="流程积木编辑"
        subtitle={`主流程 ${project.root.length} 块 · 共 ${totalBlocks} 块`}
        right={
          onUndo || onRedo ? (
            <View style={s.undoRow}>
              <StudioButton
                variant="secondary"
                size="sm"
                icon="rotate-ccw"
                label="撤销"
                disabled={!canUndo || !onUndo}
                onPress={onUndo}
              />
              <StudioButton
                variant="secondary"
                size="sm"
                icon="rotate-cw"
                label="重做"
                disabled={!canRedo || !onRedo}
                onPress={onRedo}
              />
            </View>
          ) : undefined
        }
      >
        <View style={s.breadcrumbs}>
          {breadcrumbs.map((crumb, index) => {
            const isLast = index === breadcrumbs.length - 1;
            return (
              <Pressable
                key={`${crumb.label}-${index}`}
                onPress={() => setPath(crumb.path)}
                style={({ pressed }) => [
                  s.crumb,
                  isLast && s.crumbActive,
                  pressed && s.crumbPressed,
                ]}
              >
                <Feather
                  name={index === 0 ? "layers" : "corner-down-right"}
                  size={12}
                  color={isLast ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted}
                />
                <AppText
                  style={[s.crumbText, isLast && s.crumbTextActive]}
                  numberOfLines={1}
                >
                  {crumb.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        <View style={[s.blockList, safePath.length > 0 && s.nestedRail]}>
          {currentBlocks.length === 0 ? (
            <View style={s.emptySlot}>
              <Feather name="inbox" size={16} color={STUDIO_COLORS.textMuted} />
              <AppText style={s.emptyText}>
                当前槽位为空，点击下方快捷芯片或搜索器添加步骤。
              </AppText>
            </View>
          ) : (
            currentBlocks.map((block, index) => {
              const info = describeBlock(block);
              const meta = getBlockMetadata(block.type);
              const tone = getBlockCategoryColor(meta.category);
              const isSelected = selectedBlockId === block.id;
              const range = blockRanges?.[block.id];

              return (
                <View
                  key={block.id}
                  style={[
                    s.blockCard,
                    { borderLeftColor: tone.color },
                    isSelected && s.blockCardSelected,
                  ]}
                >
                  <Pressable
                    onPress={() => handleBlockBodyPress(block)}
                    style={({ pressed }) => [s.blockMain, pressed && s.blockMainPressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${info.title}，点击选中或编辑参数`}
                  >
                    <View
                      style={[
                        s.blockIndex,
                        { backgroundColor: tone.bg, borderColor: tone.border },
                      ]}
                    >
                      <AppText style={[s.blockIndexText, { color: tone.color }]}>
                        {String(index + 1).padStart(2, "0")}
                      </AppText>
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <View style={s.blockTitleRow}>
                        <AppText style={s.blockTitle} numberOfLines={1}>
                          {info.title}
                        </AppText>
                        {range ? (
                          <AppText style={s.lineTag}>
                            L{range.startLine}
                            {range.endLine > range.startLine ? `-${range.endLine}` : ""}
                          </AppText>
                        ) : null}
                      </View>
                      <AppText style={s.blockDetail} numberOfLines={2}>
                        {info.detail}
                      </AppText>
                    </View>
                    <Feather
                      name={meta.editable ? (meta.fields.length ? "sliders" : "check") : "lock"}
                      size={15}
                      color={isSelected ? STUDIO_COLORS.accent : STUDIO_COLORS.textMuted}
                    />
                  </Pressable>

                  {info.slots.length > 0 ? (
                    <View style={s.slotRow}>
                      {info.slots.map((slot) => (
                        <Pressable
                          key={slot}
                          onPress={() =>
                            setPath([...safePath, { blockId: block.id, slot }])
                          }
                          style={({ pressed }) => [s.slotBtn, pressed && s.slotBtnPressed]}
                        >
                          <Feather
                            name="corner-down-right"
                            size={13}
                            color={STUDIO_COLORS.warn}
                          />
                          <AppText style={s.slotBtnText}>
                            进入 {slot}（{block[slot]?.length ?? 0}）
                          </AppText>
                          <Feather name="chevron-right" size={13} color={STUDIO_COLORS.warn} />
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  <View style={s.actionBar}>
                    <View style={s.actionGroupLeft}>
                      <StudioButton
                        variant="ghost"
                        size="sm"
                        icon="chevron-up"
                        accessibilityLabel="上移积木"
                        disabled={index === 0}
                        onPress={() => moveBlock(block.id, "up")}
                      />
                      <StudioButton
                        variant="ghost"
                        size="sm"
                        icon="chevron-down"
                        accessibilityLabel="下移积木"
                        disabled={index === currentBlocks.length - 1}
                        onPress={() => moveBlock(block.id, "down")}
                      />
                      <StudioButton
                        variant="ghost"
                        size="sm"
                        icon="copy"
                        accessibilityLabel="复制积木"
                        onPress={() => duplicateBlock(block.id)}
                      />
                      <StudioButton
                        variant="ghost"
                        size="sm"
                        icon="plus-circle"
                        label="下方插入"
                        onPress={() =>
                          setInsertTarget({ index: index + 1, title: info.title })
                        }
                      />
                    </View>
                    <StudioButton
                      variant="danger"
                      size="sm"
                      icon="trash-2"
                      accessibilityLabel="删除积木"
                      onPress={() => deleteBlock(block.id)}
                    />
                  </View>
                </View>
              );
            })
          )}
        </View>
      </StudioCard>

      <StudioCard eyebrow="ADD BLOCK" title="快速添加步骤">
        <View style={s.quickRow}>
          {QUICK_ADD_CHIPS.map((chip) => (
            <StudioButton
              key={chip.type}
              variant="secondary"
              size="sm"
              icon={chip.icon}
              label={chip.label}
              onPress={() => addBlock(chip.type)}
            />
          ))}
        </View>
        <Select
          title="选择要添加的积木"
          value={undefined}
          options={allBlockOptions}
          searchable
          placeholder={`搜索全部积木（共 ${ALL_ADDABLE_TYPES.length} 种）`}
          onChange={(type) => addBlock(type)}
        />
      </StudioCard>
    </View>
  );

  const codeColumn = (
    <View style={[s.column, isWide && s.rightColumn]}>
      <StudioCard
        eyebrow="LIVE CODE PREVIEW"
        title="实时代码预览"
        subtitle={
          activeRange
            ? `已高亮选中积木：第 ${activeRange.startLine}${activeRange.endLine > activeRange.startLine ? `–${activeRange.endLine}` : ""} 行`
            : "点击左侧任意积木可联动高亮对应代码行"
        }
        right={
          <View style={s.codeHeaderActions}>
            {hasErrorDiagnostics ? (
              <StatusBadge tone="warn" icon="alert-triangle" label="含诊断错误" />
            ) : null}
            <StudioButton
              variant="secondary"
              size="sm"
              icon="share-2"
              label="导出"
              onPress={onOpenExport}
            />
            {canRunOnDevice && onRunOnDevice ? (
              <StudioButton
                variant="primary"
                size="sm"
                icon="play"
                label="在设备运行"
                loading={runningOnDevice}
                onPress={onRunOnDevice}
              />
            ) : null}
          </View>
        }
      >
        <View style={s.codeBox}>
          <ScrollView
            style={[s.codeScroll, isWide && s.codeScrollWide]}
            nestedScrollEnabled
          >
            <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}>
              <View style={s.codeLinesWrap}>
                {codeLines.map((line, idx) => {
                  const lineNum = idx + 1;
                  const highlighted = Boolean(
                    activeRange &&
                      lineNum >= activeRange.startLine &&
                      lineNum <= activeRange.endLine,
                  );
                  return (
                    <View
                      key={lineNum}
                      style={[s.codeLineRow, highlighted && s.codeLineRowHighlighted]}
                    >
                      <AppText
                        style={[
                          s.lineNumber,
                          highlighted && s.lineNumberHighlighted,
                        ]}
                      >
                        {String(lineNum).padStart(2, " ")}
                      </AppText>
                      <AppText
                        selectable
                        style={[s.codeLineText, highlighted && s.codeLineTextHighlighted]}
                      >
                        {line || " "}
                      </AppText>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </ScrollView>
        </View>

        {deviceRunResult ? (
          <View
            style={[
              s.runResultCard,
              deviceRunResult.ok ? s.runResultOk : s.runResultError,
            ]}
          >
            <View style={s.runResultHead}>
              <StatusBadge
                tone={deviceRunResult.ok ? "online" : "error"}
                dot
                label={deviceRunResult.ok ? "设备执行完成" : "设备执行失败"}
              />
              {deviceRunResult.elapsedMs !== undefined ? (
                <AppText style={s.elapsedText}>{deviceRunResult.elapsedMs} ms</AppText>
              ) : null}
            </View>
            <ScrollView style={s.runResultScroll} nestedScrollEnabled>
              <AppText selectable style={s.codeLineText}>
                {deviceRunResult.text}
              </AppText>
            </ScrollView>
          </View>
        ) : null}
      </StudioCard>
    </View>
  );

  return (
    <View style={[s.layout, isWide && s.layoutWide]}>
      {editorColumn}
      {codeColumn}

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

      {insertTarget ? (
        <InsertBlockModal
          insertAfterTitle={insertTarget.title}
          onClose={() => setInsertTarget(null)}
          onPick={(type) => {
            const idx = insertTarget.index;
            setInsertTarget(null);
            addBlock(type, idx);
          }}
        />
      ) : null}

      <SheetModal
        visible={Boolean(readOnlyInspect)}
        onClose={() => setReadOnlyInspect(null)}
        eyebrow="READ-ONLY PRESERVED BLOCK"
        title={readOnlyInspect ? getBlockMetadata(readOnlyInspect.type).title : ""}
        subtitle="插件 / 视觉 / 原始脚本积木以只读方式保留，编辑其他积木时不会丢失参数。"
        scrollable
        footer={
          <View style={s.modalFooter}>
            <StudioButton
              variant="primary"
              size="md"
              label="知道了"
              onPress={() => setReadOnlyInspect(null)}
            />
          </View>
        }
      >
        {readOnlyInspect ? (
          <View style={s.codeBox}>
            <AppText selectable style={s.codeLineText}>
              {JSON.stringify(readOnlyInspect, null, 2)}
            </AppText>
          </View>
        ) : null}
      </SheetModal>
    </View>
  );
}

const s = StyleSheet.create({
  layout: {
    gap: SPACE.md,
  },
  layoutWide: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.lg,
  },
  column: {
    gap: SPACE.md,
  },
  leftColumn: {
    flex: 1.15,
    minWidth: 0,
  },
  rightColumn: {
    flex: 1,
    minWidth: 0,
  },
  undoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs + 2,
  },
  breadcrumbs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.xs + 2,
  },
  crumb: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    maxWidth: "100%",
  },
  crumbActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  crumbPressed: {
    opacity: 0.8,
  },
  crumbText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    flexShrink: 1,
  },
  crumbTextActive: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  blockList: {
    gap: SPACE.sm + 2,
  },
  nestedRail: {
    borderLeftWidth: 2,
    borderLeftColor: STUDIO_COLORS.warnBorder,
    paddingLeft: SPACE.md,
  },
  emptySlot: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    padding: SPACE.md,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
  },
  emptyText: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    flex: 1,
    lineHeight: 17,
  },
  blockCard: {
    backgroundColor: STUDIO_COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderLeftWidth: 3,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  blockCardSelected: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.surfaceHover,
  },
  blockMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    borderRadius: RADIUS.sm,
  },
  blockMainPressed: {
    opacity: 0.82,
  },
  blockIndex: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  blockIndexText: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    fontWeight: "800",
  },
  blockTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  blockTitle: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
    flex: 1,
  },
  lineTag: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
  blockDetail: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
    lineHeight: 17,
  },
  slotRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  slotBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.warnBorder,
    backgroundColor: STUDIO_COLORS.warnSoft,
  },
  slotBtnPressed: {
    opacity: 0.78,
  },
  slotBtnText: {
    ...TYPO.buttonSm,
    color: STUDIO_COLORS.warn,
  },
  actionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingTop: SPACE.xs,
    borderTopWidth: 1,
    borderTopColor: STUDIO_COLORS.border,
  },
  actionGroupLeft: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: SPACE.xs + 2,
    flex: 1,
  },
  quickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.sm,
  },
  codeHeaderActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: SPACE.sm,
  },
  codeBox: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: SPACE.sm,
    overflow: "hidden",
  },
  codeScroll: {
    maxHeight: 380,
  },
  codeScrollWide: {
    maxHeight: 560,
  },
  codeLinesWrap: {
    minWidth: "100%",
  },
  codeLineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: SPACE.md,
    paddingVertical: 1,
    borderLeftWidth: 2,
    borderLeftColor: "transparent",
  },
  codeLineRowHighlighted: {
    backgroundColor: STUDIO_COLORS.accentSoft,
    borderLeftColor: STUDIO_COLORS.accent,
  },
  lineNumber: {
    ...TYPO.code,
    width: 30,
    color: STUDIO_COLORS.textMuted,
    marginRight: SPACE.sm,
    textAlign: "right",
    userSelect: "none",
  },
  lineNumberHighlighted: {
    color: STUDIO_COLORS.accent,
    fontWeight: "700",
  },
  codeLineText: {
    ...TYPO.code,
    color: STUDIO_COLORS.codeText,
  },
  codeLineTextHighlighted: {
    color: STUDIO_COLORS.text,
  },
  runResultCard: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  runResultOk: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  runResultError: {
    backgroundColor: STUDIO_COLORS.dangerSoft,
    borderColor: STUDIO_COLORS.dangerBorder,
  },
  runResultHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  elapsedText: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
  runResultScroll: {
    maxHeight: 160,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    ...TYPO.label,
    color: STUDIO_COLORS.textSecondary,
  },
  input: {
    minHeight: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.borderStrong,
    backgroundColor: STUDIO_COLORS.codeBg,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    color: STUDIO_COLORS.text,
    ...TYPO.body,
  },
  mutedText: {
    ...TYPO.body,
    color: STUDIO_COLORS.textSecondary,
  },
  modalFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: SPACE.sm,
  },
  insertList: {
    gap: SPACE.xs + 2,
  },
  insertOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.surfaceElevated,
  },
  insertOptionPressed: {
    backgroundColor: STUDIO_COLORS.surfaceHover,
    borderColor: STUDIO_COLORS.borderAccent,
  },
  insertDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  insertTitle: {
    ...TYPO.bodyMedium,
    color: STUDIO_COLORS.text,
  },
  insertSub: {
    ...TYPO.caption,
    color: STUDIO_COLORS.textSecondary,
  },
  insertTypeTag: {
    ...TYPO.caption,
    fontFamily: MONO_FONT,
    color: STUDIO_COLORS.textMuted,
  },
});
