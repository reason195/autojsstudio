import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { Select } from "@/components/ui/select";
import { SheetModal } from "@/components/ui/sheet-modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { LAYOUT, MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { BlockLineRange } from "@/lib/autojs/codegen";
import { BlockCard } from "./BlockCard";
import {
  ALL_BLOCK_OPTIONS,
  BlockParamsModal,
  InsertBlockModal,
  QUICK_ADD_CHIPS,
} from "./BlockEditorModals";
import type { Block, DeviceRunResult, Project } from "@/lib/autojs/models";
import {
  addBlockAtPath,
  countProjectBlocks,
  deleteBlockAtPath,
  describeBlock,
  duplicateBlockAtPath,
  findBlockPath,
  getBlockMetadata,
  getBlocksAtPath,
  getPathBreadcrumbs,
  moveBlockAtPath,
  updateBlockParamsAtPath,
  type BlockListPath,
  type EditableBlockType,
} from "@/lib/studio/block-editor";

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
      const foundPath = findBlockPath(project.root, normalizedFocus);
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

  const currentBlocks = useMemo(() => getBlocksAtPath(project, safePath), [project, safePath]);
  const breadcrumbs = useMemo(() => getPathBreadcrumbs(project, safePath), [project, safePath]);
  const totalBlocks = useMemo(() => countProjectBlocks(project), [project]);
  const editingBlock = useMemo(
    () => currentBlocks.find((b) => b.id === editingBlockId) ?? null,
    [currentBlocks, editingBlockId],
  );

  const codeLines = useMemo(() => code.split("\n"), [code]);
  const activeRange = selectedBlockId && blockRanges ? blockRanges[selectedBlockId] : undefined;

  const handleSelectBlock = (blockId: string | null) => {
    setSelectedBlockId(blockId);
    onSelectBlock?.(blockId);
  };

  const addBlock = (type: EditableBlockType, insertIndex?: number) => {
    const next = addBlockAtPath(project, safePath, type, insertIndex);
    const nextList = getBlocksAtPath(next, safePath);
    const added = insertIndex === undefined ? nextList[nextList.length - 1] : nextList[insertIndex];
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
                <AppText style={[s.crumbText, isLast && s.crumbTextActive]} numberOfLines={1}>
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
              const isSelected = selectedBlockId === block.id;
              const range = blockRanges?.[block.id];

              return (
                <BlockCard
                  key={block.id}
                  block={block}
                  index={index}
                  isFirst={index === 0}
                  isLast={index === currentBlocks.length - 1}
                  selected={isSelected}
                  range={range}
                  onPress={() => handleBlockBodyPress(block)}
                  onOpenSlot={(slot) => setPath([...safePath, { blockId: block.id, slot }])}
                  onMove={(direction) => moveBlock(block.id, direction)}
                  onDuplicate={() => duplicateBlock(block.id)}
                  onInsert={() => setInsertTarget({ index: index + 1, title: info.title })}
                  onDelete={() => deleteBlock(block.id)}
                />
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
          options={ALL_BLOCK_OPTIONS}
          searchable
          placeholder={`搜索全部积木（共 ${ALL_BLOCK_OPTIONS.length} 种）`}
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
          <ScrollView style={[s.codeScroll, isWide && s.codeScrollWide]} nestedScrollEnabled>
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
                      <AppText style={[s.lineNumber, highlighted && s.lineNumberHighlighted]}>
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
          <View style={[s.runResultCard, deviceRunResult.ok ? s.runResultOk : s.runResultError]}>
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
            const next = updateBlockParamsAtPath(project, safePath, editingBlock.id, params);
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
  modalFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: SPACE.sm,
  },
});
