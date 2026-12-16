import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";

import { AppText } from "@/components/ui/app-text";
import { StatusBadge } from "@/components/ui/status-badge";
import { StudioButton } from "@/components/ui/studio-button";
import { StudioCard } from "@/components/ui/studio-card";
import { ToastBanner } from "@/components/ui/toast-banner";
import { MONO_FONT, RADIUS, SPACE, STUDIO_COLORS, TYPO } from "@/constants/studio-theme";
import type { Block, BlockType } from "@/lib/autojs/models";
import {
  availableActions,
  boundsCandidate,
  generateActionCode,
  proposeSelectors,
  selectorToMcpJson,
  shortClass,
  shortId,
  toBlock,
  withDeviceCount,
  type InspectorAction,
  type SelectorCandidate,
} from "@/lib/autojs/selector-codegen";
import type { McpSession } from "@/lib/mcp/session";
import {
  canReadUiTree,
  countSelectorMatches,
  findNodeAtPoint,
  readUiTree,
  UiTreeError,
  type UiNode,
  type UiSnapshot,
} from "@/lib/mcp/ui-tree";

type NoticeTone = "info" | "success" | "warn" | "error";

export type UiInspectorPanelProps = {
  visible: boolean;
  session: McpSession | null;
  onInsertBlock: (block: { type: BlockType; params: Block["params"] }) => void;
  onInsertCode?: (code: string) => void;
  onNotice?: (message: string, tone?: NoticeTone) => void;
};

const STALE_MS = 60_000;
const MAX_ROWS = 400;
const DEFAULT_EXPAND_DEPTH = 3;

const ACTION_LABELS: Record<InspectorAction, string> = {
  click: "点击",
  longClick: "长按",
  setText: "输入文本",
  scrollForward: "向前滚动",
  scrollBackward: "向后滚动",
  waitFor: "等待出现",
  exists: "判断存在",
  clickPoint: "坐标点击",
  swipe: "滑动",
};

function describeError(error: unknown): string {
  if (error instanceof UiTreeError) {
    switch (error.code) {
      case "NO_TOOL":
        return "设备未提供 ui_dump 或脚本执行工具，无法读取界面。";
      case "ACCESSIBILITY_OFF":
        return "未读取到控件：请在手机系统「无障碍」设置中开启 AutoJs6（Android 13+ 需先在应用信息页允许受限设置）后重试。";
      case "PAIRING_REQUIRED":
        return error.message || "请在手机 AutoJs6 弹窗或 MCP 服务器设置页点击「允许」完成配对后重试。";
      case "TOOL_DISABLED":
        return error.message || "对应工具分组未开启：请在手机 AutoJs6 → MCP 服务器设置 → 工具权限中启用。";
      case "CONSENT_COOLDOWN":
        return (
          error.message ||
          "手机截屏授权处于 60 秒冷却期：建议开启无障碍服务（Android 11+ 免授权截屏），或稍后重试。"
        );
      case "TIMEOUT":
        return "读取界面超时，请确认设备在线且 AutoJs6 在前台/后台正常运行后重试。";
      case "RATE_LIMIT":
        return error.message || "截图或界面读取触发设备限流（截屏每分钟 30 次共享配额），请稍后再试。";
      case "PARSE":
        return `界面数据解析失败：${error.message}`;
      default:
        return error.message || "读取界面失败。";
    }
  }
  return error instanceof Error ? error.message : "读取界面失败。";
}

function nodeLabel(node: UiNode): string {
  const main = node.text || node.desc || (node.id ? `#${shortId(node.id)}` : "");
  return main.replace(/\s+/g, " ").slice(0, 40);
}

export function UiInspectorPanel({
  visible,
  session,
  onInsertBlock,
  onInsertCode,
  onNotice,
}: UiInspectorPanelProps) {
  const [snapshot, setSnapshot] = useState<UiSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [pointPick, setPointPick] = useState<[number, number] | null>(null);
  const [query, setQuery] = useState("");
  const [onlyClickable, setOnlyClickable] = useState(false);
  const [onlyText, setOnlyText] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [action, setAction] = useState<InspectorAction>("click");
  const [inputValue, setInputValue] = useState("");
  const [displayWidth, setDisplayWidth] = useState(0);
  const [deviceCounts, setDeviceCounts] = useState<Record<string, number | null>>({});
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Session/endpoint changes are handled by the parent remounting via `key`.

  const caps = useMemo(
    () =>
      session ? canReadUiTree(session.tools) : { dump: false, script: false, screenshot: false },
    [session],
  );
  const canRead = Boolean(session && (caps.dump || caps.script));

  const nodes = useMemo(() => snapshot?.nodes ?? [], [snapshot]);
  const node = selected !== null ? nodes[selected] : undefined;

  const handleRefresh = useCallback(async () => {
    if (!session || loading) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const next = await readUiTree(session, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setSnapshot(next);
      setSelected(null);
      setPointPick(null);
      setDeviceCounts({});
      const initial = new Set<number>();
      next.nodes.forEach((n, i) => {
        if (n.depth === DEFAULT_EXPAND_DEPTH - 1 && next.nodes[i + 1]?.parentIndex === i)
          initial.add(i);
      });
      setCollapsed(initial);
      onNotice?.(`已读取 ${next.nodes.length} 个控件（${next.source}）`, "success");
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = describeError(err);
      setError(message);
      onNotice?.(message, "error");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, [session, loading, onNotice]);

  const selectNode = useCallback((index: number | null) => {
    setSelected(index);
    setPointPick(null);
    setCandidateIdx(0);
    setAction("click");
  }, []);

  // Candidates (local) + device uniqueness via ui_find.
  const baseCandidates = useMemo<SelectorCandidate[]>(
    () => (node ? proposeSelectors(node, nodes) : []),
    [node, nodes],
  );

  useEffect(() => {
    if (!session || !node) return;
    let cancelled = false;
    const targets = baseCandidates.filter((c) => c.spec.length > 0).slice(0, 3);
    void (async () => {
      for (const c of targets) {
        const key = `${node.index}:${c.expr}`;
        const count = await countSelectorMatches(session, selectorToMcpJson(c.spec));
        if (cancelled) return;
        setDeviceCounts((prev) => ({ ...prev, [key]: count }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, node, baseCandidates]);

  const candidates = useMemo(
    () =>
      node
        ? baseCandidates.map((c) => {
            const key = `${node.index}:${c.expr}`;
            return key in deviceCounts ? withDeviceCount(c, deviceCounts[key] ?? null) : c;
          })
        : [],
    [baseCandidates, deviceCounts, node],
  );

  const pointNode = useMemo<UiNode | undefined>(() => {
    if (!pointPick) return undefined;
    const [x, y] = pointPick;
    return {
      key: "point",
      index: -1,
      parentIndex: -1,
      depth: 0,
      indexInParent: -1,
      childCount: 0,
      className: "",
      text: "",
      desc: "",
      id: "",
      bounds: { left: x, top: y, right: x, bottom: y },
      center: [x, y],
      clickable: false,
      longClickable: false,
      editable: false,
      scrollable: false,
      checkable: false,
      checked: false,
      enabled: true,
      visible: true,
      focused: false,
      selected: false,
    };
  }, [pointPick]);

  const activeCandidate: SelectorCandidate | undefined = pointNode
    ? boundsCandidate(pointNode)
    : candidates[Math.min(candidateIdx, Math.max(0, candidates.length - 1))];
  const actionNode = pointNode ?? node;
  const actions = useMemo<InspectorAction[]>(
    () => (pointNode ? ["clickPoint", "longClick"] : node ? availableActions(node) : []),
    [node, pointNode],
  );
  const effectiveAction = actions.includes(action) ? action : (actions[0] ?? "click");

  const preview = useMemo(
    () =>
      activeCandidate
        ? generateActionCode(activeCandidate, effectiveAction, {
            text: inputValue,
            node: actionNode,
          })
        : "",
    [activeCandidate, effectiveAction, inputValue, actionNode],
  );

  const warnIfStale = () => {
    if (snapshot && Date.now() - snapshot.capturedAt > STALE_MS) {
      onNotice?.("界面可能已变化，建议重新读取后再插入。", "warn");
      return true;
    }
    return false;
  };

  const handleInsertBlock = () => {
    if (!activeCandidate) return;
    const stale = warnIfStale();
    onInsertBlock(
      toBlock(activeCandidate, effectiveAction, { text: inputValue, node: actionNode }),
    );
    if (!stale) onNotice?.(`已插入积木：${ACTION_LABELS[effectiveAction]}`, "success");
  };

  const handleInsertCode = () => {
    if (!preview || !onInsertCode) return;
    const stale = warnIfStale();
    onInsertCode(preview);
    if (!stale) onNotice?.("已插入代码片段。", "success");
  };

  // Tree rows (collapse-aware, or flat filtered).
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtering = Boolean(q || onlyClickable || onlyText);
    const out: UiNode[] = [];
    let hideBelow = Infinity;
    for (const n of nodes) {
      if (out.length >= MAX_ROWS) break;
      if (filtering) {
        if (onlyClickable && !n.clickable) continue;
        if (onlyText && !n.text && !n.desc) continue;
        if (q) {
          const hay = `${n.text} ${n.desc} ${n.id} ${n.className}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        out.push(n);
        continue;
      }
      if (n.depth > hideBelow) continue;
      hideBelow = Infinity;
      out.push(n);
      if (collapsed.has(n.index)) hideBelow = n.depth;
    }
    return { list: out, filtering };
  }, [nodes, query, onlyClickable, onlyText, collapsed]);

  const toggleCollapse = (index: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const scale =
    snapshot && displayWidth > 0 ? displayWidth / Math.max(1, snapshot.screen.width) : 0;

  const handleImagePress = (event: GestureResponderEvent) => {
    if (!snapshot || scale <= 0) return;
    const x = Math.round(event.nativeEvent.locationX / scale);
    const y = Math.round(event.nativeEvent.locationY / scale);
    const hit = findNodeAtPoint(nodes, x, y);
    if (hit) selectNode(hit.index);
    else {
      setSelected(null);
      setPointPick([x, y]);
      setAction("clickPoint");
    }
  };

  const onImageLayout = (event: LayoutChangeEvent) => {
    setDisplayWidth(Math.round(event.nativeEvent.layout.width));
  };

  if (!visible) return null;

  const statusBadge = !session ? (
    <StatusBadge label="未连接设备" tone="offline" dot />
  ) : loading ? (
    <StatusBadge label="读取中…" tone="warn" dot />
  ) : error ? (
    <StatusBadge label="读取失败" tone="error" dot />
  ) : snapshot ? (
    <StatusBadge label={`${snapshot.source} · ${nodes.length}`} tone="online" dot />
  ) : (
    <StatusBadge label="待读取" tone="neutral" />
  );

  return (
    <StudioCard
      eyebrow="UI INSPECTOR"
      title="控件拾取器"
      subtitle="读取设备当前界面，点选控件生成选择器与动作代码"
      right={statusBadge}
    >
      {!session ? (
        <View style={s.empty}>
          <Feather name="smartphone" size={20} color={STUDIO_COLORS.textMuted} />
          <AppText style={s.emptyText}>请先在上方连接 MCP Bridge 设备，再读取界面。</AppText>
        </View>
      ) : !canRead ? (
        <ToastBanner
          tone="warn"
          message="当前设备未提供 ui_dump 或脚本执行工具，无法读取控件树。"
        />
      ) : null}

      {session && canRead ? (
        <View style={s.toolbar}>
          <StudioButton
            label={snapshot ? "重新读取界面" : "读取当前界面"}
            icon="refresh-cw"
            variant="primary"
            size="sm"
            loading={loading}
            onPress={() => void handleRefresh()}
          />
          {!caps.screenshot ? <StatusBadge label="无截图工具，仅树列表" tone="neutral" /> : null}
          {snapshot?.truncated ? <StatusBadge label="节点已截断" tone="warn" /> : null}
          {snapshot?.window?.packageName ? (
            <AppText style={s.caption} numberOfLines={1}>
              {snapshot.window.packageName}
            </AppText>
          ) : null}
        </View>
      ) : null}

      {error ? (
        <ToastBanner
          tone="error"
          message={error}
          actionLabel="重试"
          onAction={() => void handleRefresh()}
        />
      ) : null}

      {snapshot ? (
        <View style={s.body}>
          {snapshot.screenshot ? (
            <View style={s.shotWrap} onLayout={onImageLayout}>
              {scale > 0 ? (
                <Pressable onPress={handleImagePress} accessibilityLabel="点击截图选择控件">
                  <Image
                    source={{ uri: snapshot.screenshot.uri }}
                    style={{ width: displayWidth, height: snapshot.screen.height * scale }}
                    resizeMode="stretch"
                  />
                  {nodes.map((n) =>
                    n.visible && n.index !== selected ? (
                      <View
                        key={n.key}
                        pointerEvents="none"
                        style={[
                          s.box,
                          {
                            left: n.bounds.left * scale,
                            top: n.bounds.top * scale,
                            width: Math.max(1, (n.bounds.right - n.bounds.left) * scale),
                            height: Math.max(1, (n.bounds.bottom - n.bounds.top) * scale),
                          },
                        ]}
                      />
                    ) : null,
                  )}
                  {node ? (
                    <View
                      pointerEvents="none"
                      style={[
                        s.boxActive,
                        {
                          left: node.bounds.left * scale,
                          top: node.bounds.top * scale,
                          width: Math.max(2, (node.bounds.right - node.bounds.left) * scale),
                          height: Math.max(2, (node.bounds.bottom - node.bounds.top) * scale),
                        },
                      ]}
                    />
                  ) : null}
                  {pointPick ? (
                    <View
                      pointerEvents="none"
                      style={[
                        s.pointDot,
                        { left: pointPick[0] * scale - 6, top: pointPick[1] * scale - 6 },
                      ]}
                    />
                  ) : null}
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <View style={s.treeCol}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="搜索 text / desc / id / 类名"
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.input}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={s.toolbar}>
              <StatusBadge
                label="只看可点击"
                tone={onlyClickable ? "accent" : "neutral"}
                onPress={() => setOnlyClickable((v) => !v)}
              />
              <StatusBadge
                label="只看有文本"
                tone={onlyText ? "accent" : "neutral"}
                onPress={() => setOnlyText((v) => !v)}
              />
              {node && node.parentIndex >= 0 ? (
                <StatusBadge
                  label="选父节点 ↑"
                  icon="corner-left-up"
                  onPress={() => selectNode(node.parentIndex)}
                />
              ) : null}
            </View>
            <ScrollView style={s.tree} nestedScrollEnabled>
              {rows.list.length === 0 ? (
                <AppText style={s.caption}>没有匹配的控件。</AppText>
              ) : null}
              {rows.list.map((n) => {
                const hasChildren = nodes[n.index + 1]?.parentIndex === n.index;
                const active = n.index === selected;
                return (
                  <Pressable
                    key={n.key}
                    onPress={() => selectNode(n.index)}
                    style={[
                      s.row,
                      active && s.rowActive,
                      {
                        paddingLeft: rows.filtering
                          ? SPACE.sm
                          : SPACE.sm + Math.min(n.depth, 12) * 10,
                      },
                    ]}
                  >
                    {!rows.filtering && hasChildren ? (
                      <Pressable onPress={() => toggleCollapse(n.index)} hitSlop={6}>
                        <Feather
                          name={collapsed.has(n.index) ? "chevron-right" : "chevron-down"}
                          size={12}
                          color={STUDIO_COLORS.textMuted}
                        />
                      </Pressable>
                    ) : (
                      <View style={s.chevronSpace} />
                    )}
                    <AppText style={[s.rowClass, n.clickable && s.rowClickable]} numberOfLines={1}>
                      {shortClass(n.className)}
                    </AppText>
                    <AppText style={s.rowText} numberOfLines={1}>
                      {nodeLabel(n)}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      ) : null}

      {node ? (
        <View style={s.detail}>
          <AppText style={s.sectionLabel}>属性</AppText>
          {[
            ["id", node.id],
            ["text", node.text],
            ["desc", node.desc],
            ["class", node.className],
            [
              "bounds",
              `[${node.bounds.left},${node.bounds.top}][${node.bounds.right},${node.bounds.bottom}]`,
            ],
            ["center", `${node.center[0]}, ${node.center[1]}`],
            [
              "flags",
              [
                node.clickable && "clickable",
                node.longClickable && "longClickable",
                node.editable && "editable",
                node.scrollable && "scrollable",
                node.checked && "checked",
                !node.enabled && "disabled",
              ]
                .filter(Boolean)
                .join(" · ") || "—",
            ],
          ].map(([k, v]) => (
            <View key={k} style={s.propRow}>
              <AppText style={s.propKey}>{k}</AppText>
              <AppText style={s.propVal} selectable numberOfLines={2}>
                {v || "—"}
              </AppText>
            </View>
          ))}

          <AppText style={s.sectionLabel}>候选选择器</AppText>
          {candidates.map((c, i) => {
            const active = i === candidateIdx;
            const unique = (c.deviceCount ?? c.localCount) === 1;
            return (
              <Pressable
                key={`${c.expr}-${i}`}
                onPress={() => setCandidateIdx(i)}
                style={[s.cand, active && s.candActive]}
              >
                <View style={s.candHead}>
                  <AppText style={s.code} numberOfLines={2}>
                    {c.expr}
                    {c.compass ? `.compass("${c.compass}")` : ""}
                  </AppText>
                  <StatusBadge label={String(c.score)} tone={c.score >= 60 ? "online" : "warn"} />
                </View>
                <View style={s.toolbar}>
                  <StatusBadge
                    label={`本地 ${c.localCount}`}
                    tone={c.localCount === 1 ? "neutral" : "warn"}
                  />
                  {c.deviceCount !== undefined ? (
                    <StatusBadge
                      label={`设备 ${c.deviceCount}`}
                      tone={c.deviceCount === 1 ? "online" : "warn"}
                    />
                  ) : null}
                  {!unique ? <StatusBadge label="不唯一" tone="error" /> : null}
                </View>
                {c.warnings.map((w) => (
                  <AppText key={w} style={s.warnText}>
                    {w}
                  </AppText>
                ))}
              </Pressable>
            );
          })}
        </View>
      ) : pointPick ? (
        <ToastBanner
          tone="info"
          message={`此处无控件，可以坐标 (${pointPick[0]}, ${pointPick[1]}) 插入 clickPoint。`}
        />
      ) : snapshot ? (
        <AppText style={s.caption}>点选截图或树列表中的控件查看属性。</AppText>
      ) : null}

      {activeCandidate ? (
        <View style={s.detail}>
          <AppText style={s.sectionLabel}>动作</AppText>
          <View style={s.toolbar}>
            {actions.map((a) => (
              <StatusBadge
                key={a}
                label={ACTION_LABELS[a]}
                tone={a === effectiveAction ? "accent" : "neutral"}
                onPress={() => setAction(a)}
              />
            ))}
          </View>
          {effectiveAction === "setText" ? (
            <TextInput
              value={inputValue}
              onChangeText={setInputValue}
              placeholder="要输入的文本"
              placeholderTextColor={STUDIO_COLORS.textMuted}
              style={s.input}
            />
          ) : null}
          <View style={s.codeBox}>
            <AppText style={s.code} selectable>
              {preview}
            </AppText>
          </View>
          <View style={s.toolbar}>
            <StudioButton
              label="插入为积木"
              icon="plus-square"
              variant="primary"
              size="sm"
              onPress={handleInsertBlock}
            />
            {onInsertCode ? (
              <StudioButton label="插入代码" icon="code" size="sm" onPress={handleInsertCode} />
            ) : null}
          </View>
        </View>
      ) : null}
    </StudioCard>
  );
}

const s = StyleSheet.create({
  empty: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingVertical: SPACE.sm },
  emptyText: { ...TYPO.body, color: STUDIO_COLORS.textSecondary, flex: 1 },
  toolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm },
  caption: { ...TYPO.caption, color: STUDIO_COLORS.textMuted, flexShrink: 1 },
  body: { gap: SPACE.md },
  shotWrap: {
    width: "100%",
    maxWidth: 360,
    alignSelf: "center",
    borderRadius: RADIUS.md,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    backgroundColor: STUDIO_COLORS.codeBg,
  },
  box: {
    position: "absolute",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: STUDIO_COLORS.cyanBorder,
  },
  boxActive: {
    position: "absolute",
    borderWidth: 2,
    borderColor: STUDIO_COLORS.accent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  pointDot: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: STUDIO_COLORS.warn,
    backgroundColor: STUDIO_COLORS.warnSoft,
  },
  treeCol: { gap: SPACE.sm },
  input: {
    ...TYPO.body,
    color: STUDIO_COLORS.text,
    backgroundColor: STUDIO_COLORS.codeBg,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
  },
  tree: {
    maxHeight: 320,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: STUDIO_COLORS.codeBg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingRight: SPACE.sm,
  },
  rowActive: { backgroundColor: STUDIO_COLORS.accentSoft },
  chevronSpace: { width: 12 },
  rowClass: { ...TYPO.code, color: STUDIO_COLORS.textSecondary, flexShrink: 0, maxWidth: 140 },
  rowClickable: { color: STUDIO_COLORS.accent },
  rowText: { ...TYPO.caption, color: STUDIO_COLORS.text, flex: 1 },
  detail: { gap: SPACE.sm },
  sectionLabel: { ...TYPO.eyebrow, color: STUDIO_COLORS.cyan },
  propRow: { flexDirection: "row", gap: SPACE.sm },
  propKey: { ...TYPO.label, color: STUDIO_COLORS.textMuted, width: 56 },
  propVal: { ...TYPO.code, color: STUDIO_COLORS.codeText, flex: 1 },
  cand: {
    gap: 6,
    padding: SPACE.sm,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    borderRadius: RADIUS.md,
  },
  candActive: {
    borderColor: STUDIO_COLORS.borderAccent,
    backgroundColor: STUDIO_COLORS.accentSoft,
  },
  candHead: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  code: { ...TYPO.code, fontFamily: MONO_FONT, color: STUDIO_COLORS.codeText, flex: 1 },
  warnText: { ...TYPO.caption, color: STUDIO_COLORS.warn },
  codeBox: {
    backgroundColor: STUDIO_COLORS.codeBg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: STUDIO_COLORS.border,
    padding: SPACE.md,
  },
});
