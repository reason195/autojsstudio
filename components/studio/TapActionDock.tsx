import { Feather } from "@expo/vector-icons";
import { memo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { tapStyles as s } from "@/components/studio/tap-record-styles";
import { AppText, AppTextInput } from "@/components/ui/app-text";
import { StudioButton } from "@/components/ui/studio-button";
import { STUDIO_COLORS } from "@/constants/studio-theme";
import type { UiNode } from "@/lib/mcp/ui-tree";
import {
  formatNodeLabel,
  type GestureDirection,
  type OnMissingPolicy,
  type TapActionKind,
} from "@/lib/studio/tap-builder";

export type TapActionDockOptions = {
  waitSec: number;
  onMissing: OnMissingPolicy;
  inputText: string;
};

export type TapActionDockProps = {
  selectedNode: UiNode | null;
  ratioPoint: [number, number] | null;
  gestureDir: GestureDirection;
  onGestureDirChange: (dir: GestureDirection) => void;
  dockAtTop: boolean;
  /** 贴底时离画面底部的距离：平时贴边，跨 App 时才给底部手势条让位。 */
  bottomOffset: number;
  /** 贴顶时离画面顶部的距离：跨 App 时下面还多一条黄色横幅，要跟着下移。 */
  topOffset: number;
  maxHeight: number;
  onAddAction: (action: TapActionKind, opts: TapActionDockOptions) => void;
  onClose: () => void;
};

const MISSING_OPTIONS: { key: OnMissingPolicy; label: string }[] = [
  { key: "skip", label: "找不到跳过" },
  { key: "retry", label: "等会重试" },
  { key: "pause", label: "暂停提醒" },
];

export const TapActionDock = memo(function TapActionDock({
  selectedNode,
  ratioPoint,
  gestureDir,
  onGestureDirChange,
  dockAtTop,
  bottomOffset,
  topOffset,
  maxHeight,
  onAddAction,
  onClose,
}: TapActionDockProps) {
  const [waitSec, setWaitSec] = useState<number>(2);
  const [onMissing, setOnMissing] = useState<OnMissingPolicy>("skip");
  const [inputDraft, setInputDraft] = useState<string>("");

  if (!selectedNode && !ratioPoint) {
    return (
      // 浮在画面底部，不占布局高度；pointerEvents none 让点击照常落到画布上。
      <View style={[s.actionHint, s.actionHintFloating]} pointerEvents="none">
        <Feather name="mouse-pointer" size={13} color={STUDIO_COLORS.textMuted} />
        <AppText style={s.actionHintText} numberOfLines={1}>
          点选画面上的控件或位置即可添加步骤
        </AppText>
      </View>
    );
  }

  const trigger = (action: TapActionKind) => {
    onAddAction(action, { waitSec, onMissing, inputText: inputDraft });
  };

  return (
    <View
      style={[
        s.actionDock,
        dockAtTop
          ? [s.actionDockTop, { top: topOffset }]
          : [s.actionDockBottom, { bottom: bottomOffset }],
      ]}
    >
      <ScrollView style={{ maxHeight }} nestedScrollEnabled showsVerticalScrollIndicator>
        <View style={s.actionDockHead}>
          <AppText style={s.actionDockTitle} numberOfLines={1}>
            {selectedNode
              ? `「${formatNodeLabel(selectedNode)}」`
              : `位置 (${Math.round((ratioPoint?.[0] ?? 0) * 100)}%, ${Math.round((ratioPoint?.[1] ?? 0) * 100)}%)`}
          </AppText>

          <View style={s.actionDockHeadRight}>
            <View style={s.dirToggle}>
              <Pressable
                onPress={() => onGestureDirChange("right")}
                style={[s.dirBtn, gestureDir === "right" && s.dirBtnActive]}
              >
                <AppText style={[s.dirText, gestureDir === "right" && s.dirTextActive]}>
                  右滑切回
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => onGestureDirChange("left")}
                style={[s.dirBtn, gestureDir === "left" && s.dirBtnActive]}
              >
                <AppText style={[s.dirText, gestureDir === "left" && s.dirTextActive]}>
                  左滑切回
                </AppText>
              </Pressable>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="关闭操作菜单"
              hitSlop={8}
              style={s.dockCloseBtn}
            >
              <Feather name="x" size={16} color={STUDIO_COLORS.textSecondary} />
            </Pressable>
          </View>
        </View>

        {selectedNode?.editable ? (
          <AppTextInput
            value={inputDraft}
            onChangeText={setInputDraft}
            placeholder="输入要填写的文字内容…"
            placeholderTextColor={STUDIO_COLORS.textMuted}
            style={s.inlineInput}
          />
        ) : null}

        <View style={s.actionButtonsRow}>
          <StudioButton
            label="点击控件"
            variant="primary"
            size="sm"
            icon="mouse-pointer"
            disabled={!selectedNode && !ratioPoint}
            onPress={() => trigger("click")}
          />
          <StudioButton
            label="找字点击"
            variant="secondary"
            size="sm"
            icon="crosshair"
            disabled={!selectedNode && !ratioPoint}
            onPress={() => trigger("ocrClick")}
          />
          <StudioButton
            label="慢滑浏览"
            variant="secondary"
            size="sm"
            icon="clock"
            onPress={() => trigger("browse")}
          />
          <StudioButton
            label="切回原 App"
            variant="secondary"
            size="sm"
            icon="corner-up-left"
            onPress={() => trigger("crossReturn")}
          />
          <StudioButton
            label="安全返回"
            variant="ghost"
            size="sm"
            icon="arrow-left"
            onPress={() => trigger("safeBack")}
          />
          {selectedNode?.editable ? (
            <StudioButton
              label="填入文字"
              variant="primary"
              size="sm"
              icon="type"
              onPress={() => trigger("inputText")}
            />
          ) : null}
          {selectedNode ? (
            <StudioButton
              label="设为返回锚点"
              variant="ghost"
              size="sm"
              icon="anchor"
              onPress={() => trigger("anchor")}
            />
          ) : null}
        </View>

        {/* Compact Wait & Missing Policy Row */}
        <View style={s.policyRow}>
          <View style={s.stepper}>
            <AppText style={s.policyLabel}>执行后停</AppText>
            <Pressable onPress={() => setWaitSec((v) => Math.max(0, v - 1))} style={s.stepBtn}>
              <AppText style={s.stepBtnText}>-</AppText>
            </Pressable>
            <AppText style={s.stepVal}>{waitSec}s</AppText>
            <Pressable onPress={() => setWaitSec((v) => Math.min(30, v + 1))} style={s.stepBtn}>
              <AppText style={s.stepBtnText}>+</AppText>
            </Pressable>
          </View>

          <View style={s.missingRow}>
            {MISSING_OPTIONS.map((opt) => {
              const active = onMissing === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setOnMissing(opt.key)}
                  style={[s.missingChip, active && s.missingChipActive]}
                >
                  <AppText style={[s.missingText, active && s.missingTextActive]}>
                    {opt.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </View>
  );
});
