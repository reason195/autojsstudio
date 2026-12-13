import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { aiProjectSchema } from "@/lib/autojs/ai-schema";
import {
  AiServiceNotConfiguredError,
  rewriteProjectWithUserConfig,
} from "@/lib/autojs/direct-rewrite";
import type { Project } from "@/lib/autojs/models";
import {
  acceptAiCandidateReview,
  createAiCandidateReview,
  summarizeProjectDiff,
  type ProjectDiffSummary,
} from "@/lib/studio/ai-rewrite-state";
import {
  loadStoredProjectLibrary,
  restoreStoredProjectLibraryBackup,
  saveStoredProjectLibrary,
} from "@/lib/studio/project-storage";
import {
  cloneProject,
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

const MAX_HISTORY_STEPS = 20;
const PERSIST_DEBOUNCE_MS = 250;
const AI_REWRITE_HISTORY_LABEL = "AI 改写";

export type NoticeTone = "info" | "success" | "warn" | "error";

export type AiRewriteDiffState = {
  projectId: string;
  summary: string;
  diff: ProjectDiffSummary;
  /** 改写前的草稿，仅用于在 UI 里逐块对比（不再单独维护撤销栈）。 */
  previousProject: Project;
};

type HistoryEntry = {
  project: Project;
  label?: string;
};

type ProjectHistoryState = {
  past: HistoryEntry[];
  future: HistoryEntry[];
};

const EMPTY_HISTORY: ProjectHistoryState = { past: [], future: [] };

export type UseProjectLibraryResult = {
  library: ProjectLibraryState;
  project: Project;
  storageReady: boolean;
  corruptedError: string | null;
  hasBackup: boolean;
  notice: string;
  noticeTone: NoticeTone;
  setNotice: (message: string, tone?: NoticeTone) => void;
  clearNotice: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  updateActiveProject: (
    nextProject: Project | ((current: Project) => Project),
    nextNotice?: string,
  ) => void;
  selectProject: (id: string) => void;
  createProject: (kind: "blank" | "sample", name?: string) => void;
  renameProject: (id: string, name: string) => void;
  duplicateProject: (id: string) => void;
  deleteProject: (id: string) => void;
  restoreBackup: () => Promise<void>;
  resetCorrupted: () => void;
  rewriting: boolean;
  canUndoAi: boolean;
  lastAiDiff: AiRewriteDiffState | null;
  rewriteWithAi: (prompt: string) => Promise<{ ok: boolean; needsAiSettings?: boolean }>;
  cancelAiRewrite: () => void;
  dismissAiDiff: () => void;
};

export function useProjectLibrary(): UseProjectLibraryResult {
  const [library, setLibrary] = useState<ProjectLibraryState>(() => createInitialLibrary());
  const [storageReady, setStorageReady] = useState(false);
  const [corruptedError, setCorruptedError] = useState<string | null>(null);
  const [hasBackup, setHasBackup] = useState(false);
  const [notice, setNoticeText] = useState("");
  const [noticeTone, setNoticeTone] = useState<NoticeTone>("info");
  const [history, setHistory] = useState<ProjectHistoryState>(EMPTY_HISTORY);
  const [rewriting, setRewriting] = useState(false);
  const [lastAiDiff, setLastAiDiff] = useState<AiRewriteDiffState | null>(null);

  const libraryRef = useRef(library);
  const corruptedErrorRef = useRef(corruptedError);
  const historyRef = useRef(history);
  const storageReadyRef = useRef(false);

  // Refs mirror state outside of render; every state write below also sets its ref.
  useEffect(() => {
    libraryRef.current = library;
  }, [library]);

  useEffect(() => {
    corruptedErrorRef.current = corruptedError;
  }, [corruptedError]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  const projectRevisionRef = useRef(0);
  const rewritingRef = useRef(false);
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const aiRequestSeqRef = useRef(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSaveRef = useRef<{ state: ProjectLibraryState; forceOverwrite: boolean } | null>(
    null,
  );
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const project = useMemo(() => getActiveProject(library), [library]);

  const setNotice = useCallback((message: string, tone: NoticeTone = "info") => {
    setNoticeText(message);
    setNoticeTone(tone);
  }, []);

  const clearNotice = useCallback(() => {
    setNoticeText("");
  }, []);

  const cancelPendingPersist = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
  }, []);

  const flushPersist = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    if (corruptedErrorRef.current && !pending.forceOverwrite) {
      pendingSaveRef.current = null;
      return;
    }
    pendingSaveRef.current = null;
    saveQueueRef.current = saveQueueRef.current
      .then(() => saveStoredProjectLibrary(pending.state))
      .catch(() => {
        if (mountedRef.current) {
          setNotice("保存本地项目失败，请检查设备存储空间", "error");
        }
      });
  }, [setNotice]);

  const enqueuePersist = useCallback(
    (next: ProjectLibraryState, forceOverwrite = false) => {
      if (corruptedErrorRef.current && !forceOverwrite) {
        setNotice(
          "存储存在待恢复的异常数据，当前更改暂仅保存在内存；请打开项目库恢复或重置。",
          "warn",
        );
        return;
      }
      pendingSaveRef.current = {
        state: next,
        forceOverwrite: forceOverwrite || Boolean(pendingSaveRef.current?.forceOverwrite),
      };
      if (!storageReadyRef.current) return;
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        flushPersist();
      }, PERSIST_DEBOUNCE_MS);
    },
    [flushPersist, setNotice],
  );

  const commitLibrary = useCallback(
    (
      updater: (current: ProjectLibraryState) => ProjectLibraryState,
      options?: { forceOverwrite?: boolean; resetHistory?: boolean },
    ): ProjectLibraryState => {
      const next = updater(libraryRef.current);
      libraryRef.current = next;
      projectRevisionRef.current += 1;
      setLibrary(next);
      if (options?.resetHistory) {
        historyRef.current = EMPTY_HISTORY;
        setHistory(EMPTY_HISTORY);
      }
      enqueuePersist(next, options?.forceOverwrite);
      return next;
    },
    [enqueuePersist],
  );

  useEffect(() => {
    mountedRef.current = true;
    loadStoredProjectLibrary()
      .then((res) => {
        if (!mountedRef.current) return;
        if (!pendingSaveRef.current) {
          libraryRef.current = res.state;
          setLibrary(res.state);
        }
        setHasBackup(res.hasBackup);
        if (res.corruptedError) {
          corruptedErrorRef.current = res.corruptedError;
          setCorruptedError(res.corruptedError);
          setNotice(res.corruptedError, "error");
        }
        storageReadyRef.current = true;
        setStorageReady(true);
      })
      .catch(() => {
        if (!mountedRef.current) return;
        storageReadyRef.current = true;
        setStorageReady(true);
      });
    return () => {
      aiRequestSeqRef.current += 1;
      aiAbortControllerRef.current?.abort();
      aiAbortControllerRef.current = null;
      rewritingRef.current = false;
      flushPersist();
      mountedRef.current = false;
    };
  }, [flushPersist, setNotice]);

  useEffect(() => {
    if (storageReady) {
      flushPersist();
    }
  }, [storageReady, flushPersist]);

  const pushPastSnapshot = useCallback((snapshot: Project, label?: string) => {
    const prev = historyRef.current;
    const nextPast = [...prev.past, { project: cloneProject(snapshot), label }].slice(
      -MAX_HISTORY_STEPS,
    );
    const nextHistory: ProjectHistoryState = { past: nextPast, future: [] };
    historyRef.current = nextHistory;
    setHistory(nextHistory);
  }, []);

  const updateActiveProject = useCallback(
    (nextOrUpdater: Project | ((current: Project) => Project), nextNotice?: string) => {
      const currentActive = getActiveProject(libraryRef.current);
      // 传函数式更新时基于最新的项目状态计算，避免异步回调里拿到过期闭包丢步骤。
      const nextProject =
        typeof nextOrUpdater === "function" ? nextOrUpdater(currentActive) : nextOrUpdater;
      if (currentActive.id === nextProject.id) {
        pushPastSnapshot(currentActive);
      } else {
        historyRef.current = EMPTY_HISTORY;
        setHistory(EMPTY_HISTORY);
      }
      commitLibrary((current) => updateProjectInLibrary(current, nextProject));
      if (nextNotice) setNotice(nextNotice, "success");
    },
    [commitLibrary, pushPastSnapshot, setNotice],
  );

  const undo = useCallback(() => {
    const currentHistory = historyRef.current;
    if (currentHistory.past.length === 0) return;
    const previousEntry = currentHistory.past[currentHistory.past.length - 1];
    const active = getActiveProject(libraryRef.current);
    if (previousEntry.project.id !== active.id) {
      historyRef.current = EMPTY_HISTORY;
      setHistory(EMPTY_HISTORY);
      return;
    }
    const nextHistory: ProjectHistoryState = {
      past: currentHistory.past.slice(0, -1),
      future: [
        { project: cloneProject(active), label: previousEntry.label },
        ...currentHistory.future,
      ].slice(0, MAX_HISTORY_STEPS),
    };
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    commitLibrary((current) => updateProjectInLibrary(current, previousEntry.project));
    if (previousEntry.label === AI_REWRITE_HISTORY_LABEL) {
      setLastAiDiff(null);
      setNotice("已撤销上次 AI 改写并恢复原草稿。", "info");
    } else {
      setNotice("已撤销上一步更改", "info");
    }
  }, [commitLibrary, setNotice]);

  const redo = useCallback(() => {
    const currentHistory = historyRef.current;
    if (currentHistory.future.length === 0) return;
    const nextEntry = currentHistory.future[0];
    const active = getActiveProject(libraryRef.current);
    if (nextEntry.project.id !== active.id) {
      historyRef.current = EMPTY_HISTORY;
      setHistory(EMPTY_HISTORY);
      return;
    }
    const nextHistory: ProjectHistoryState = {
      past: [
        ...currentHistory.past,
        { project: cloneProject(active), label: nextEntry.label },
      ].slice(-MAX_HISTORY_STEPS),
      future: currentHistory.future.slice(1),
    };
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    commitLibrary((current) => updateProjectInLibrary(current, nextEntry.project));
    setNotice("已重做更改", "info");
  }, [commitLibrary, setNotice]);

  const abortInFlightAiRewrite = useCallback(
    (notifyUser = false) => {
      const hadInFlight = rewritingRef.current || aiAbortControllerRef.current !== null;
      aiRequestSeqRef.current += 1;
      if (aiAbortControllerRef.current) {
        aiAbortControllerRef.current.abort();
        aiAbortControllerRef.current = null;
      }
      rewritingRef.current = false;
      if (mountedRef.current) {
        setRewriting(false);
        if (notifyUser && hadInFlight) {
          setNotice("已取消 AI 改写，当前项目未更改。", "info");
        }
      }
    },
    [setNotice],
  );

  const cancelAiRewrite = useCallback(() => {
    abortInFlightAiRewrite(true);
  }, [abortInFlightAiRewrite]);

  const selectProject = useCallback(
    (id: string) => {
      try {
        abortInFlightAiRewrite(false);
        commitLibrary((current) => switchActiveProject(current, id), {
          resetHistory: true,
        });
        setLastAiDiff(null);
        setNotice("已切换当前项目。", "info");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "切换项目失败。", "error");
      }
    },
    [abortInFlightAiRewrite, commitLibrary, setNotice],
  );

  const createProject = useCallback(
    (kind: "blank" | "sample", name?: string) => {
      try {
        abortInFlightAiRewrite(false);
        let createdName = "";
        commitLibrary(
          (current) => {
            const created = createProjectInLibrary(current, { kind, name });
            createdName = created.project.name;
            return created.state;
          },
          { resetHistory: true },
        );
        setLastAiDiff(null);
        setNotice(`已创建项目：${createdName}`, "success");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "创建项目失败。", "error");
      }
    },
    [abortInFlightAiRewrite, commitLibrary, setNotice],
  );

  const renameProject = useCallback(
    (id: string, name: string) => {
      try {
        commitLibrary((current) => renameProjectInLibrary(current, id, name));
        setNotice("项目已重命名。", "success");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "重命名失败。", "error");
      }
    },
    [commitLibrary, setNotice],
  );

  const duplicateProject = useCallback(
    (id: string) => {
      try {
        abortInFlightAiRewrite(false);
        let copyName = "";
        commitLibrary(
          (current) => {
            const duplicated = duplicateProjectInLibrary(current, id);
            copyName = duplicated.project.name;
            return duplicated.state;
          },
          { resetHistory: true },
        );
        setLastAiDiff(null);
        setNotice(`已复制副本：${copyName}`, "success");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "复制项目失败。", "error");
      }
    },
    [abortInFlightAiRewrite, commitLibrary, setNotice],
  );

  const deleteProject = useCallback(
    (id: string) => {
      try {
        abortInFlightAiRewrite(false);
        commitLibrary((current) => deleteProjectInLibrary(current, id), {
          resetHistory: true,
        });
        setLastAiDiff(null);
        setNotice("已删除项目。", "info");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "删除项目失败。", "error");
      }
    },
    [abortInFlightAiRewrite, commitLibrary, setNotice],
  );

  const restoreBackup = useCallback(async () => {
    try {
      abortInFlightAiRewrite(false);
      const restored = await restoreStoredProjectLibraryBackup();
      if (!mountedRef.current) return;
      cancelPendingPersist();
      corruptedErrorRef.current = null;
      setCorruptedError(null);
      libraryRef.current = restored;
      projectRevisionRef.current += 1;
      setLibrary(restored);
      historyRef.current = EMPTY_HISTORY;
      setHistory(EMPTY_HISTORY);
      setLastAiDiff(null);
      setNotice("已从有效备份恢复本地项目库。", "success");
    } catch (error) {
      if (mountedRef.current) {
        setNotice(error instanceof Error ? error.message : "备份恢复失败。", "error");
      }
    }
  }, [abortInFlightAiRewrite, cancelPendingPersist, setNotice]);

  const resetCorrupted = useCallback(() => {
    abortInFlightAiRewrite(false);
    const fresh = createInitialLibrary();
    corruptedErrorRef.current = null;
    setCorruptedError(null);
    commitLibrary(() => fresh, { forceOverwrite: true, resetHistory: true });
    setLastAiDiff(null);
    setNotice("已重置为默认示例项目库。", "info");
  }, [abortInFlightAiRewrite, commitLibrary, setNotice]);

  const rewriteWithAi = useCallback(
    async (prompt: string): Promise<{ ok: boolean; needsAiSettings?: boolean }> => {
      if (rewritingRef.current) {
        return { ok: false };
      }
      const controller = new AbortController();
      const requestSeq = ++aiRequestSeqRef.current;
      aiAbortControllerRef.current = controller;
      rewritingRef.current = true;
      setRewriting(true);

      const startSnapshot = cloneProject(getActiveProject(libraryRef.current));
      const startRevision = projectRevisionRef.current;

      try {
        const seedForAi: Project =
          startSnapshot.root.length > 0
            ? startSnapshot
            : {
                ...startSnapshot,
                root: [{ id: "wait-accessibility", type: "waitForAccessibility" }],
              };
        const safeProject = aiProjectSchema.parse(seedForAi);
        const result = await rewriteProjectWithUserConfig({
          prompt,
          project: safeProject,
          signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted || aiRequestSeqRef.current !== requestSeq) {
          return { ok: false };
        }

        const currentActive = getActiveProject(libraryRef.current);
        if (currentActive.id !== startSnapshot.id) {
          setNotice("AI 改写返回时当前活动项目已切换，已放弃覆盖以保护数据。", "warn");
          return { ok: false };
        }
        if (projectRevisionRef.current !== startRevision) {
          setNotice("AI 改写期间项目已被手动修改，已跳过自动覆盖以防丢失更改。", "warn");
          return { ok: false };
        }

        const review = createAiCandidateReview(startSnapshot, result.project, result.summary);
        const { updatedProject, undoSnapshot } = acceptAiCandidateReview(review);
        const diff = summarizeProjectDiff(startSnapshot, updatedProject);

        pushPastSnapshot(startSnapshot, AI_REWRITE_HISTORY_LABEL);
        commitLibrary((current) => updateProjectInLibrary(current, updatedProject));
        setLastAiDiff({
          projectId: updatedProject.id,
          summary: undoSnapshot.summary,
          diff,
          previousProject: startSnapshot,
        });
        setNotice(`${undoSnapshot.summary} · 已应用改写（可撤销）`, "success");
        return { ok: true };
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted || aiRequestSeqRef.current !== requestSeq) {
          return { ok: false };
        }
        if (error instanceof AiServiceNotConfiguredError) {
          setNotice(error.message, "warn");
          return { ok: false, needsAiSettings: true };
        }
        setNotice(
          error instanceof Error ? error.message : "AI 改写失败；当前项目未更改。",
          "error",
        );
        return { ok: false };
      } finally {
        if (aiRequestSeqRef.current === requestSeq) {
          aiAbortControllerRef.current = null;
          rewritingRef.current = false;
          if (mountedRef.current) {
            setRewriting(false);
          }
        }
      }
    },
    [commitLibrary, pushPastSnapshot, setNotice],
  );

  const dismissAiDiff = useCallback(() => {
    setLastAiDiff(null);
  }, []);

  const topPast = history.past[history.past.length - 1];
  const canUndoAi = Boolean(
    topPast && topPast.label === AI_REWRITE_HISTORY_LABEL && topPast.project.id === project.id,
  );
  const visibleAiDiff = canUndoAi && lastAiDiff?.projectId === project.id ? lastAiDiff : null;

  return {
    library,
    project,
    storageReady,
    corruptedError,
    hasBackup,
    notice,
    noticeTone,
    setNotice,
    clearNotice,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo,
    redo,
    updateActiveProject,
    selectProject,
    createProject,
    renameProject,
    duplicateProject,
    deleteProject,
    restoreBackup,
    resetCorrupted,
    rewriting,
    canUndoAi,
    lastAiDiff: visibleAiDiff,
    rewriteWithAi,
    cancelAiRewrite,
    dismissAiDiff,
  };
}
