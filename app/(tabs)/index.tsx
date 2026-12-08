import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { diagnoseScript } from "@/lib/autojs/diagnose";
import { generateCode } from "@/lib/autojs/codegen";
import { emptyPlugins, type Block, type DevicePlugins, type Project } from "@/lib/autojs/models";
import { parseDevicePluginStatuses } from "@/lib/mcp/device-info";
import { aiProjectSchema } from "@/lib/autojs/ai-schema";
import { McpBridgePanel } from "@/components/studio/McpBridgePanel";
import AiServiceSettings from "@/components/studio/AiServiceSettings";
import { ProjectLibraryModal } from "@/components/studio/ProjectLibraryModal";
import { BlockEditorSection } from "@/components/studio/BlockEditorSection";
import { ScriptExportModal } from "@/components/studio/ScriptExportModal";
import { AiReviewModal } from "@/components/studio/AiReviewModal";
import {
  AiServiceNotConfiguredError,
  rewriteProjectWithUserConfig,
} from "@/lib/autojs/direct-rewrite";
import { countProjectBlocks, describeBlock } from "@/lib/studio/block-editor";
import { getScriptFilename } from "@/lib/studio/export-script";
import {
  acceptAiCandidateReview,
  applyAiUndoSnapshot,
  createAiCandidateReview,
  type AiCandidateReview,
  type AiUndoSnapshot,
} from "@/lib/studio/ai-rewrite-state";
import {
  createInitialLibrary,
  createProjectInLibrary,
  deleteProjectInLibrary,
  duplicateProjectInLibrary,
  getActiveProject,
  renameProjectInLibrary,
  switchActiveProject,
  updateProjectInLibrary,
  type ProjectLibraryState,
} from "@/lib/studio/project-store";
import {
  loadStoredProjectLibrary,
  restoreStoredProjectLibraryBackup,
  saveStoredProjectLibrary,
} from "@/lib/studio/project-storage";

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
type Panel = "write" | "blocks" | "diagnose" | "device";
const panels: [Panel, string, string][] = [
  ["write", "⌁", "生成"],
  ["blocks", "▤", "积木"],
  ["diagnose", "⌕", "诊断"],
  ["device", "◉", "设备"],
];

function Tag({
  children,
  tone = "muted",
}: {
  children: string;
  tone?: "muted" | "lime" | "warn";
}) {
  const color = tone === "lime" ? C.lime : tone === "warn" ? C.orange : C.muted;
  return (
    <View
      style={[
        s.tag,
        { borderColor: color + "55", backgroundColor: color + "12" },
      ]}
    >
      <Text style={{ color, fontSize: 10, fontWeight: "700" }}>{children}</Text>
    </View>
  );
}
function SectionHead({
  eyebrow,
  title,
  right,
}: {
  eyebrow: string;
  title: string;
  right?: string;
}) {
  return (
    <View style={s.sectionHead}>
      <View>
        <Text style={s.eyebrow}>{eyebrow}</Text>
        <Text style={s.sectionTitle}>{title}</Text>
      </View>
      {right ? <Text style={s.smallMuted}>{right}</Text> : null}
    </View>
  );
}
function BlockRow({
  index,
  block,
}: {
  index: number;
  block: Block;
}) {
  const info = describeBlock(block);
  const color = index === 2 ? C.cyan : index === 3 ? C.orange : C.lime;
  return (
    <View style={s.blockRow}>
      <View style={[s.blockIndex, { borderColor: color + "66" }]}>
        <Text style={{ color, fontSize: 10, fontWeight: "800" }}>
          {String(index + 1).padStart(2, "0")}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.blockTitle}>{info.title}</Text>
        <Text style={s.blockDetail}>{info.detail}</Text>
      </View>
      <Text style={{ color: C.muted, fontSize: 12 }}>{info.editable ? "可编" : "只读"}</Text>
    </View>
  );
}
export default function HomeScreen() {
  const [panel, setPanel] = useState<Panel>("write");
  const [prompt, setPrompt] = useState(
    "进入频道签到，识别倒计时并浏览 15 秒，然后关闭弹窗",
  );
  const [notice, setNotice] = useState("");
  const [library, setLibrary] = useState<ProjectLibraryState>(() => createInitialLibrary());
  const [storageReady, setStorageReady] = useState(false);
  const [corruptedError, setCorruptedError] = useState<string | null>(null);
  const [hasBackup, setHasBackup] = useState(false);
  const [libraryVisible, setLibraryVisible] = useState(false);
  const [exportVisible, setExportVisible] = useState(false);
  const [aiCandidate, setAiCandidate] = useState<AiCandidateReview | null>(null);
  const [aiUndo, setAiUndo] = useState<AiUndoSnapshot | null>(null);
  const [plugins, setPlugins] = useState<DevicePlugins>(emptyPlugins);
  const [bridgeReady, setBridgeReady] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [aiSettingsVisible, setAiSettingsVisible] = useState(false);

  const project = useMemo(() => getActiveProject(library), [library]);
  const totalBlocks = useMemo(() => countProjectBlocks(project), [project]);
  const scriptFilename = useMemo(() => getScriptFilename(project), [project]);
  const code = useMemo(() => generateCode(project), [project]);
  const diagnostics = useMemo(() => diagnoseScript(code, plugins), [code, plugins]);

  useEffect(() => {
    let mounted = true;
    loadStoredProjectLibrary()
      .then((res) => {
        if (!mounted) return;
        setLibrary(res.state);
        setHasBackup(res.hasBackup);
        if (res.corruptedError) {
          setCorruptedError(res.corruptedError);
          setNotice(res.corruptedError);
        }
        setStorageReady(true);
      })
      .catch(() => {
        if (!mounted) return;
        setStorageReady(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const commitLibrary = useCallback(
    (next: ProjectLibraryState, forceOverwrite = false) => {
      setLibrary(next);
      if (corruptedError && !forceOverwrite) {
        setNotice("存储存在待恢复的异常数据，当前更改暂仅保存在内存；请打开项目库恢复或重置。");
        return;
      }
      saveStoredProjectLibrary(next).catch(() => {
        setNotice("保存本机项目失败，请检查设备存储空间。");
      });
    },
    [corruptedError],
  );

  const handleProjectChange = useCallback(
    (nextProject: Project, nextNotice?: string) => {
      const nextLibrary = updateProjectInLibrary(library, nextProject);
      commitLibrary(nextLibrary);
      if (nextNotice) setNotice(nextNotice);
    },
    [library, commitLibrary],
  );

  const send = async () => {
    setRewriting(true);
    try {
      const seedForAi: Project =
        project.root.length > 0
          ? project
          : {
              ...project,
              root: [{ id: "wait-accessibility", type: "waitForAccessibility" }],
            };
      const safeProject = aiProjectSchema.parse(seedForAi);
      const result = await rewriteProjectWithUserConfig({ prompt, project: safeProject });
      setAiCandidate(createAiCandidateReview(project, result.project, result.summary));
      setNotice("AI 改写候选已生成，请审阅对比后决定是否应用。");
    } catch (error) {
      if (error instanceof AiServiceNotConfiguredError) {
        setNotice(error.message);
        setAiSettingsVisible(true);
      } else {
        setNotice(error instanceof Error ? error.message : "AI 改写失败；当前项目未更改。");
      }
    } finally {
      setRewriting(false);
    }
  };

  const acceptCandidate = () => {
    if (!aiCandidate) return;
    const { updatedProject, undoSnapshot } = acceptAiCandidateReview(aiCandidate);
    const nextLibrary = updateProjectInLibrary(library, updatedProject);
    commitLibrary(nextLibrary);
    setAiUndo(undoSnapshot);
    setAiCandidate(null);
    setNotice(`${undoSnapshot.summary} · 已应用改写（支持一步撤销）`);
  };

  const undoLastAiRewrite = () => {
    const { restoredProject, nextUndo } = applyAiUndoSnapshot(project, aiUndo);
    if (!restoredProject) return;
    const nextLibrary = updateProjectInLibrary(library, restoredProject);
    commitLibrary(nextLibrary);
    setAiUndo(nextUndo);
    setNotice("已撤销上次 AI 改写并恢复原草稿。");
  };

  const run = () => setNotice(bridgeReady
    ? "Bridge 已响应，但此按钮仍只展示运行边界；脚本执行需在设备面板选择工具并逐次确认。"
    : "设备尚未连接：脚本仅在本页预览，未发送或执行。");
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar barStyle="light-content" />
      <View style={s.header}>
        <View style={s.brandMark}>
          <Text style={{ color: C.bg, fontWeight: "900", fontSize: 17 }}>
            ⌘
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.brand}>
            AUTOJS6 <Text style={{ color: C.lime }}>STUDIO</Text>
          </Text>
          <Text style={s.projectSub}>
            {project.name} · {storageReady ? "本机存储" : "加载中"}
          </Text>
        </View>
        <TouchableOpacity
          style={s.devicePill}
          onPress={() => setLibraryVisible(true)}
        >
          <Text style={s.devicePillText}>项目 ({library.projects.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={s.devicePill}
          onPress={() => setPanel("device")}
        >
          <View style={[s.dot, bridgeReady && { backgroundColor: C.lime }]} />
          <Text style={s.devicePillText}>{bridgeReady ? "Bridge 已响应" : "未连接"}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setAiSettingsVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="AI 服务设置"
          style={{ width: 32, height: 32, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ color: C.lime, fontSize: 16, fontWeight: "700" }}>⚙</Text>
        </TouchableOpacity>
      </View>
      {notice ? (
        <TouchableOpacity onPress={() => setNotice("")} style={s.notice}>
          <Text style={s.noticeText}>{notice}</Text>
          <Text style={{ color: C.muted }}>×</Text>
        </TouchableOpacity>
      ) : null}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {panel === "write" && (
          <>
            <View style={s.hero}>
              <View style={s.heroTop}>
                <TouchableOpacity onPress={() => setLibraryVisible(true)}>
                  <Tag tone="lime">切换 / 管理项目 ▾</Tag>
                </TouchableOpacity>
                <Text style={s.projectId}>ID / {project.id}</Text>
              </View>
              <Text style={s.heroTitle}>
                把想做的事，{`\n`}编排成脚本预览。
              </Text>
              <Text style={s.heroDesc}>
                本地编辑流程或通过 AI 生成 Block 候选；先静态诊断，再连接设备确认执行。
              </Text>
            </View>
            {corruptedError ? (
              <TouchableOpacity
                onPress={() => setLibraryVisible(true)}
                style={[s.callout, { borderColor: C.red + "88" }]}
              >
                <Text style={[s.calloutTitle, { color: C.red }]}>
                  检测到本地项目存储异常（未自动覆盖）
                </Text>
                <Text style={s.calloutText}>
                  点击打开项目库，选择从上次有效备份恢复或手动重置。
                </Text>
              </TouchableOpacity>
            ) : null}
            <View style={s.card}>
              <SectionHead
                eyebrow="NATURAL LANGUAGE"
                title="描述你的自动化"
                right={rewriting ? "正在改写…" : "AI 改写需主动触发"}
              />
              <TextInput
                value={prompt}
                onChangeText={setPrompt}
                multiline
                placeholder="例如：打开某 App，找到签到按钮…"
                placeholderTextColor="#65766E"
                style={s.input}
              />
              <Text style={s.smallMuted}>
                AI 仅返回受限 Block DSL；通过结构与表达式校验后将打开审阅窗口，确认接受才替换当前草稿，且不会调用 MCP 或执行脚本。
              </Text>
              <Text style={[s.smallMuted, { marginTop: 8 }]}>
                提示词和当前积木草稿会直连你配置的模型服务；本应用不经手 API Key。云端服务可能计费。
              </Text>
              <View style={s.promptFoot}>
                <Text style={s.smallMuted}>
                  建议补充目标 App、退出条件与等待时间
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {aiUndo && aiUndo.projectId === project.id ? (
                    <TouchableOpacity onPress={undoLastAiRewrite} style={s.runButton}>
                      <Text style={s.runButtonText}>撤销上次改写</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity disabled={rewriting || !prompt.trim()} style={s.primaryButton} onPress={send}>
                    <Text style={s.primaryButtonText}>{rewriting ? "AI 改写中…" : "AI 改写积木 ↗"}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={s.eyebrow}>CURRENT PROJECT</Text>
                  <Text style={s.projectTitle}>{project.name}</Text>
                </View>
                <TouchableOpacity onPress={() => setLibraryVisible(true)}>
                  <Tag tone="lime">本机草稿 · 管理</Tag>
                </TouchableOpacity>
              </View>
              <View style={s.metaRow}>
                <Text style={s.metaText}>Rhino 2.0.0-SNAPSHOT</Text>
                <Text style={s.metaSep}>·</Text>
                <Text style={s.metaText}>AutoJs6 6.8.0+</Text>
              </View>
              <View style={s.modeSwitch}>
                <View style={[s.mode, s.modeActive]}>
                  <Text style={s.modeActiveText}>
                    Blocks {project.root.length}（共 {totalBlocks} 块）
                  </Text>
                </View>
                <View style={s.mode}>
                  <Text style={s.modeText}>JavaScript 预览</Text>
                </View>
              </View>
              {project.root.length === 0 ? (
                <Text style={[s.smallMuted, { paddingVertical: 10 }]}>
                  当前空白项目暂无积木；点击下方进入积木编辑器添加步骤。
                </Text>
              ) : (
                project.root.slice(0, 4).map((block, index) => (
                  <BlockRow key={block.id} block={block} index={index} />
                ))
              )}
              <TouchableOpacity
                style={s.textAction}
                onPress={() => setPanel("blocks")}
              >
                <Text style={s.actionText}>打开积木编辑器（{project.root.length} 块）→</Text>
              </TouchableOpacity>
            </View>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <SectionHead eyebrow="SCRIPT PREVIEW" title="生成代码预览" />
                <TouchableOpacity onPress={() => setExportVisible(true)}>
                  <Text style={s.actionText}>复制 / 分享 ↗</Text>
                </TouchableOpacity>
              </View>
              <View style={s.codeHeader}>
                <View style={s.codeDot} />
                <Text style={s.codeLabel}>{scriptFilename}</Text>
                <Text style={s.codeLabel}>JS</Text>
              </View>
              <View style={s.codeBox}>
                <Text numberOfLines={12} style={s.codeText}>
                  {code}
                </Text>
              </View>
              <View style={s.runRow}>
                <Tag>仅预览 · 未真机验证</Tag>
                <TouchableOpacity onPress={run} style={s.runButton}>
                  <Text style={s.runButtonText}>▷ 查看运行边界</Text>
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}
        {panel === "blocks" && (
          <BlockEditorSection
            project={project}
            code={code}
            onChangeProject={handleProjectChange}
            onOpenExport={() => setExportVisible(true)}
          />
        )}
        {panel === "diagnose" && (
          <>
            <SectionHead
              eyebrow="PRE-RUN CHECK"
              title="静态诊断"
              right={`${diagnostics.length} 项提示`}
            />
            <View style={s.callout}>
              <Text style={s.calloutTitle}>安全扫描 · 轻量规则</Text>
              <Text style={s.calloutText}>
                检查插件依赖、const 重赋值、循环风险与图像回收。不是 Rhino AST
                或真机运行时验证。
              </Text>
            </View>
            {diagnostics.map((item, i) => (
              <View
                key={`${item.code}-${i}`}
                style={[
                  s.diagnostic,
                  {
                    borderLeftColor:
                      item.severity === "ERROR" ? C.red : C.orange,
                  },
                ]}
              >
                <View style={s.rowBetween}>
                  <Text
                    style={[
                      s.diagnosticLevel,
                      { color: item.severity === "ERROR" ? C.red : C.orange },
                    ]}
                  >
                    {item.severity} · {item.code}
                  </Text>
                  {item.line ? (
                    <Text style={s.smallMuted}>L{item.line}</Text>
                  ) : null}
                </View>
                <Text style={s.diagnosticMsg}>{item.message}</Text>
                {item.fix ? <Text style={s.fix}>↳ {item.fix}</Text> : null}
              </View>
            ))}
            <View style={s.card}>
              <Text style={s.eyebrow}>规则覆盖</Text>
              <Text style={s.mutedBody}>
                const 再赋值 · 插件状态 · while 无等待 · captureScreen/clip 与
                recycle 配对
              </Text>
            </View>
          </>
        )}
        {panel === "device" && (
          <>
            <SectionHead
              eyebrow="DEVICE BRIDGE"
              title="设备与插件"
              right="Bridge 状态见下方"
            />
            <View style={s.callout}><Text style={s.calloutTitle}>逐次确认，才会发出 Bridge 请求</Text><Text style={s.calloutText}>设备写入和脚本执行都不会由 AI 自动触发；每次调用前展示完整 payload。</Text></View>
            <View style={s.card}>
              <Text style={s.eyebrow}>PLUGIN INVENTORY</Text>
              {(
                [
                  "ocr",
                  "opencv",
                  "barcode",
                  "yolo",
                  "flow",
                  "mail",
                  "docs",
                ] as const
              ).map((name) => (
                <View key={name} style={s.pluginRow}>
                  <Text style={s.pluginName}>{name}</Text>
                  <Tag tone={plugins[name] === "available" ? "lime" : plugins[name] === "missing" ? "warn" : "muted"}>
                    {plugins[name] === "available" ? "已安装/可用" : plugins[name] === "missing" ? "缺失/停用" : "未知"}
                  </Tag>
                </View>
              ))}
            </View>
            <View style={s.card}>
              <SectionHead eyebrow="SCREEN PICKER" title="屏幕拾取器" />
              <Text style={s.mutedBody}>
                原生悬浮窗权限、控件树拾取、ROI 框选与取色尚未接入。计划通过
                Android 前台服务与 AutoJs6 MCP Bridge 实现。
              </Text>
              <TouchableOpacity
                onPress={() =>
                  setNotice(
                    "屏幕拾取器未连接：需要 Android 原生权限和 AutoJs6 端配合。",
                  )
                }
                style={s.textAction}
              >
                <Text style={s.actionText}>了解接入边界 →</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
        <McpBridgePanel
          visible={panel === "device"}
          onBridgeReady={setBridgeReady}
          onDeviceInfo={(result) => {
            const parsed = parseDevicePluginStatuses(result);
            if (Object.keys(parsed).length) {
              setPlugins((previous) => ({ ...previous, ...parsed }));
            }
          }}
        />
        <View style={s.footer}>
          <Text style={s.footerText}>AUTOJS6 MOBILE STUDIO · PROTOTYPE</Text>
          <Text style={s.footerText}>
            原生桥接待接入 · 脚本运行前请在设备端复核
          </Text>
        </View>
      </ScrollView>
      <View style={s.dock}>
        {panels.map(([key, icon, title]) => (
          <TouchableOpacity
            key={key}
            onPress={() => setPanel(key)}
            style={s.dockItem}
          >
            <Text style={[s.dockIcon, panel === key && { color: C.lime }]}>
              {icon}
            </Text>
            <Text
              style={[
                s.dockLabel,
                panel === key && { color: C.lime, fontWeight: "700" },
              ]}
            >
              {title}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <Modal
        visible={aiSettingsVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setAiSettingsVisible(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={["top", "bottom"]}>
          <AiServiceSettings
            onBack={() => setAiSettingsVisible(false)}
            onSaved={() => setNotice("本机 AI 服务已保存；后续改写将直连所选服务。")}
          />
        </SafeAreaView>
      </Modal>
      <ProjectLibraryModal
        visible={libraryVisible}
        library={library}
        corruptedError={corruptedError}
        hasBackup={hasBackup}
        onClose={() => setLibraryVisible(false)}
        onSelectProject={(id) => {
          commitLibrary(switchActiveProject(library, id));
          setAiCandidate(null);
          setNotice("已切换当前项目。");
        }}
        onCreateProject={(kind, name) => {
          const created = createProjectInLibrary(library, { kind, name });
          commitLibrary(created.state);
          setAiCandidate(null);
          setNotice(`已创建项目：${created.project.name}`);
        }}
        onRenameProject={(id, name) => {
          commitLibrary(renameProjectInLibrary(library, id, name));
          setNotice("项目已重命名。");
        }}
        onDuplicateProject={(id) => {
          const duplicated = duplicateProjectInLibrary(library, id);
          commitLibrary(duplicated.state);
          setAiCandidate(null);
          setNotice(`已复制副本：${duplicated.project.name}`);
        }}
        onDeleteProject={(id) => {
          commitLibrary(deleteProjectInLibrary(library, id));
          setAiCandidate(null);
          setNotice("已删除项目。");
        }}
        onRestoreBackup={async () => {
          try {
            const restored = await restoreStoredProjectLibraryBackup();
            setCorruptedError(null);
            setLibrary(restored);
            setNotice("已从有效备份恢复本地项目库。");
          } catch (error) {
            setNotice(error instanceof Error ? error.message : "备份恢复失败。");
          }
        }}
        onResetCorrupted={() => {
          const fresh = createInitialLibrary();
          setCorruptedError(null);
          commitLibrary(fresh, true);
          setNotice("已重置为默认示例项目库。");
        }}
      />
      <ScriptExportModal
        visible={exportVisible}
        project={project}
        code={code}
        onClose={() => setExportVisible(false)}
        onExportNotice={(msg) => setNotice(msg)}
      />
      <AiReviewModal
        candidate={aiCandidate}
        onDiscard={() => {
          setAiCandidate(null);
          setNotice("已放弃 AI 改写候选，原项目未更改。");
        }}
        onAccept={acceptCandidate}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    gap: 11,
  },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: C.lime,
    alignItems: "center",
    justifyContent: "center",
  },
  brand: { color: C.text, fontSize: 12, fontWeight: "900", letterSpacing: 1.4 },
  projectSub: { color: C.muted, fontSize: 10, marginTop: 3 },
  devicePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  dot: { width: 6, height: 6, backgroundColor: C.orange, borderRadius: 3 },
  devicePillText: { color: C.muted, fontSize: 10 },
  content: { padding: 18, paddingBottom: 24, gap: 14 },
  notice: {
    backgroundColor: C.panel2,
    marginHorizontal: 16,
    marginTop: 8,
    borderColor: C.line,
    borderWidth: 1,
    borderRadius: 10,
    padding: 11,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  noticeText: { color: C.lime, fontSize: 11, flex: 1 },
  hero: { paddingTop: 8, paddingBottom: 3 },
  heroTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  tag: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  projectId: { color: "#607168", fontSize: 9, letterSpacing: 1.3 },
  heroTitle: {
    color: C.text,
    fontSize: 28,
    lineHeight: 35,
    fontWeight: "800",
    letterSpacing: -0.8,
    marginTop: 15,
  },
  heroDesc: { color: C.muted, fontSize: 12, lineHeight: 19, marginTop: 8 },
  card: {
    backgroundColor: C.panel,
    borderColor: C.line,
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginBottom: 13,
  },
  eyebrow: {
    color: C.cyan,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginBottom: 5,
  },
  sectionTitle: { color: C.text, fontWeight: "700", fontSize: 18 },
  smallMuted: { color: C.muted, fontSize: 10 },
  input: {
    backgroundColor: C.bg,
    color: C.text,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    minHeight: 82,
    paddingHorizontal: 12,
    paddingVertical: 11,
    textAlignVertical: "top",
    fontSize: 13,
    lineHeight: 20,
  },
  promptFoot: {
    marginTop: 11,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  primaryButton: {
    backgroundColor: C.lime,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  primaryButtonText: { color: C.bg, fontWeight: "800", fontSize: 11 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  projectTitle: { color: C.text, fontSize: 15, fontWeight: "700" },
  metaRow: { flexDirection: "row", gap: 7, marginTop: 6, marginBottom: 13 },
  metaText: { color: C.muted, fontSize: 10 },
  metaSep: { color: C.lime, fontSize: 10 },
  modeSwitch: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.bg,
    borderRadius: 9,
    padding: 3,
    marginBottom: 5,
    gap: 6,
  },
  mode: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7 },
  modeActive: { backgroundColor: C.panel2 },
  modeText: { color: C.muted, fontSize: 10 },
  modeActiveText: { color: C.lime, fontSize: 10, fontWeight: "700" },
  blockRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  blockIndex: {
    width: 29,
    height: 29,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  blockTitle: { color: C.text, fontSize: 12, fontWeight: "600" },
  blockDetail: { color: C.muted, fontSize: 10, marginTop: 3 },
  textAction: { paddingTop: 12, alignSelf: "flex-start" },
  actionText: { color: C.lime, fontSize: 11, fontWeight: "700" },
  codeHeader: {
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    backgroundColor: C.bg,
    padding: 10,
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
    marginTop: 3,
  },
  codeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.lime },
  codeLabel: { color: C.muted, fontSize: 9, flex: 1 },
  codeBox: {
    backgroundColor: "#080D0B",
    borderWidth: 1,
    borderColor: C.line,
    borderBottomLeftRadius: 9,
    borderBottomRightRadius: 9,
    padding: 11,
  },
  codeText: {
    color: "#B9C8BE",
    fontFamily: "monospace",
    fontSize: 9,
    lineHeight: 15,
  },
  runRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
  },
  runButton: {
    borderWidth: 1,
    borderColor: C.lime + "66",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  runButtonText: { color: C.lime, fontWeight: "700", fontSize: 10 },
  callout: {
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    padding: 13,
  },
  calloutTitle: { color: C.lime, fontWeight: "700", fontSize: 12 },
  calloutText: { color: C.muted, fontSize: 11, lineHeight: 17, marginTop: 5 },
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
  diagnostic: {
    borderLeftWidth: 3,
    borderRadius: 10,
    backgroundColor: C.panel,
    borderColor: C.line,
    borderWidth: 1,
    padding: 13,
    gap: 7,
  },
  diagnosticLevel: { fontSize: 10, fontWeight: "800", letterSpacing: 0.7 },
  diagnosticMsg: { color: C.text, fontSize: 12, lineHeight: 18 },
  fix: { color: C.muted, fontSize: 10, lineHeight: 16 },
  mutedBody: { color: C.muted, fontSize: 11, lineHeight: 18 },
  deviceCard: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
  },
  deviceGlyph: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 13,
  },
  deviceTitle: { color: C.text, fontSize: 16, fontWeight: "700" },
  deviceDesc: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 7,
    maxWidth: 290,
  },
  outlineButton: {
    borderWidth: 1,
    borderColor: C.lime + "77",
    borderRadius: 9,
    paddingHorizontal: 15,
    paddingVertical: 10,
    marginTop: 15,
  },
  outlineText: { color: C.lime, fontSize: 11, fontWeight: "700" },
  pluginRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 9,
    borderBottomColor: C.line,
    borderBottomWidth: 1,
  },
  pluginName: { color: C.text, fontFamily: "monospace", fontSize: 12 },
  footer: { alignItems: "center", gap: 5, paddingVertical: 10 },
  footerText: { color: "#65766E", fontSize: 8, letterSpacing: 0.7 },
  dock: {
    flexDirection: "row",
    justifyContent: "space-around",
    borderTopWidth: 1,
    borderTopColor: C.line,
    backgroundColor: C.panel,
    paddingTop: 9,
    paddingBottom: 8,
  },
  dockItem: { alignItems: "center", minWidth: 56, gap: 2 },
  dockIcon: { fontSize: 17, color: C.muted },
  dockLabel: { fontSize: 9, color: C.muted },
});
