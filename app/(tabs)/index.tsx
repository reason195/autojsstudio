import { useMemo, useState } from "react";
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
import { emptyPlugins, type DevicePlugins } from "@/lib/autojs/models";
import { parseDevicePluginStatuses } from "@/lib/mcp/device-info";
import { sampleProject } from "@/lib/studio/sample-project";
import { aiProjectSchema } from "@/lib/autojs/ai-schema";
import { McpBridgePanel } from "@/components/studio/McpBridgePanel";
import AiServiceSettings from "@/components/studio/AiServiceSettings";
import {
  AiServiceNotConfiguredError,
  rewriteProjectWithUserConfig,
} from "@/lib/autojs/direct-rewrite";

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
const labels: Record<string, [string, string]> = {
  waitForAccessibility: ["等待无障碍服务", "权限 / 设备"],
  clickSelector: ["定位并点击控件", "无障碍优先 · 坐标回退"],
  ocr: ["读取屏幕文字", "局部 OCR · 自动回收"],
  sleep: ["等待 15 秒", "动态延时"],
  back: ["返回", "设备操作"],
  home: ["回到桌面", "设备操作"],
  flow: ["等待并操作", "Flow 链式"],
};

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
  block: (typeof sampleProject.root)[number];
}) {
  const [title, detail] = labels[block.type] ?? [block.type, "AutoJs6 6.8+"];
  const color = index === 2 ? C.cyan : index === 3 ? C.orange : C.lime;
  return (
    <View style={s.blockRow}>
      <View style={[s.blockIndex, { borderColor: color + "66" }]}>
        <Text style={{ color, fontSize: 10, fontWeight: "800" }}>
          {String(index + 1).padStart(2, "0")}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.blockTitle}>{title}</Text>
        <Text style={s.blockDetail}>{detail}</Text>
      </View>
      <Text style={{ color: C.muted, fontSize: 18 }}>⋮</Text>
    </View>
  );
}
export default function HomeScreen() {
  const [panel, setPanel] = useState<Panel>("write");
  const [prompt, setPrompt] = useState(
    "进入频道签到，识别倒计时并浏览 15 秒，然后关闭弹窗",
  );
  const [notice, setNotice] = useState("");
  const [project, setProject] = useState(sampleProject);
  const [plugins, setPlugins] = useState<DevicePlugins>(emptyPlugins);
  const [bridgeReady, setBridgeReady] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [aiSettingsVisible, setAiSettingsVisible] = useState(false);
  const code = useMemo(() => generateCode(project), [project]);
  const diagnostics = useMemo(() => diagnoseScript(code, plugins), [code, plugins]);
  const send = async () => {
    setRewriting(true);
    try {
      const safeProject = aiProjectSchema.parse(project);
      const result = await rewriteProjectWithUserConfig({ prompt, project: safeProject });
      setProject(result.project);
      setNotice(`${result.summary} · 已通过 Block DSL 安全校验`);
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
          <Text style={s.projectSub}>掌上脚本工作台 · v6.8+</Text>
        </View>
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
                <Tag tone="lime">新建自动化</Tag>
                <Text style={s.projectId}>PROJECT / 01</Text>
              </View>
              <Text style={s.heroTitle}>
                把想做的事，{`\n`}写成可运行的脚本。
              </Text>
              <Text style={s.heroDesc}>
                描述目标后生成流程与代码。先诊断，再连接设备。
              </Text>
            </View>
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
                AI 仅返回受限 Block DSL；通过结构与表达式校验后才替换当前草稿。不会调用 MCP 或执行脚本。
              </Text>
              <Text style={[s.smallMuted, { marginTop: 8 }]}>
                提示词和当前积木草稿会直连你配置的模型服务；本应用不经手 API Key。云端服务可能计费。
              </Text>
              <View style={s.promptFoot}>
                <Text style={s.smallMuted}>
                  建议补充目标 App、退出条件与等待时间
                </Text>
                <TouchableOpacity disabled={rewriting || !prompt.trim()} style={s.primaryButton} onPress={send}>
                  <Text style={s.primaryButtonText}>{rewriting ? "AI 改写中…" : "AI 改写积木 ↗"}</Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <View>
                  <Text style={s.eyebrow}>CURRENT PROJECT</Text>
                  <Text style={s.projectTitle}>{project.name}</Text>
                </View>
                <Tag tone="lime">草稿</Tag>
              </View>
              <View style={s.metaRow}>
                <Text style={s.metaText}>Rhino 2.0.0-SNAPSHOT</Text>
                <Text style={s.metaSep}>·</Text>
                <Text style={s.metaText}>AutoJs6 6.8.0+</Text>
              </View>
              <View style={s.modeSwitch}>
                <View style={[s.mode, s.modeActive]}>
                  <Text style={s.modeActiveText}>Blocks {project.root.length}</Text>
                </View>
                <View style={s.mode}>
                  <Text style={s.modeText}>JavaScript</Text>
                </View>
                <Text style={{ color: C.muted, fontSize: 11 }}>双视图预览</Text>
              </View>
              {project.root.slice(0, 4).map((block, index) => (
                <BlockRow key={block.id} block={block} index={index} />
              ))}
              <TouchableOpacity
                style={s.textAction}
                onPress={() => setPanel("blocks")}
              >
                <Text style={s.actionText}>查看完整流程 →</Text>
              </TouchableOpacity>
            </View>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <SectionHead eyebrow="SCRIPT PREVIEW" title="生成代码" />
                <TouchableOpacity onPress={() => setPanel("blocks")}>
                  <Text style={s.actionText}>查看积木 →</Text>
                </TouchableOpacity>
              </View>
              <View style={s.codeHeader}>
                <View style={s.codeDot} />
                <Text style={s.codeLabel}>checkin.js</Text>
                <Text style={s.codeLabel}>JS</Text>
              </View>
              <View style={s.codeBox}>
                <Text numberOfLines={12} style={s.codeText}>
                  {code}
                </Text>
              </View>
              <View style={s.runRow}>
                <Tag>未运行</Tag>
                <TouchableOpacity onPress={run} style={s.runButton}>
                  <Text style={s.runButtonText}>▷ 查看运行边界</Text>
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}
        {panel === "blocks" && (
          <>
            <SectionHead
              eyebrow="VISUAL EDITOR"
              title="流程积木"
              right="主流程 · 5 块"
            />
            <View style={s.callout}>
              <Text style={s.calloutTitle}>双向视图已就绪</Text>
              <Text style={s.calloutText}>
                当前演示显示 Block DSL 树与对应 JavaScript 预览。完整文本 AST
                反向解析器尚未接入。
              </Text>
            </View>
            <View style={s.card}>
              {project.root.map((block, index) => (
                <BlockRow key={block.id} block={block} index={index} />
              ))}
            </View>
            <SectionHead eyebrow="NESTED SLOTS" title="流程控制目录" />
            <View style={s.catalog}>
              {[
                "if / else",
                "for (const x of list)",
                "whileGuard ≤ max",
                "try / catch",
                "Flow 链式等待",
                "rawJs 局部片段",
              ].map((item) => (
                <View key={item} style={s.catalogItem}>
                  <Text style={s.catalogPlus}>＋</Text>
                  <Text style={s.catalogText}>{item}</Text>
                </View>
              ))}
            </View>
            <View style={s.card}>
              <Text style={s.eyebrow}>JAVASCRIPT OUTPUT</Text>
              <Text style={s.codeText}>{code}</Text>
            </View>
          </>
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
