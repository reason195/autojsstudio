import { describe, expect, it } from "vitest";
import { aiProjectSchema } from "../lib/autojs/ai-schema";
import { generateCode } from "../lib/autojs/codegen";
import { diagnoseScript } from "../lib/autojs/diagnose";
import { emptyPlugins, type Project } from "../lib/autojs/models";
import {
  acceptAiCandidateReview,
  applyAiUndoSnapshot,
  createAiCandidateReview,
  summarizeProjectDiff,
} from "../lib/studio/ai-rewrite-state";
import {
  addBlockAtPath,
  countProjectBlocks,
  deleteBlockAtPath,
  duplicateBlockAtPath,
  LINEAR_EDITABLE_BLOCK_TYPES,
  moveBlockAtPath,
  updateBlockParamsAtPath,
} from "../lib/studio/block-editor";
import {
  buildExportScriptPayload,
  getScriptFilename,
} from "../lib/studio/export-script";
import {
  PROJECT_LIBRARY_BACKUP_KEY,
  PROJECT_LIBRARY_STORAGE_KEY,
  PROJECT_STORE_SCHEMA_VERSION,
  createInitialLibrary,
  createProjectInLibrary,
  deleteProjectInLibrary,
  duplicateProjectInLibrary,
  getActiveProject,
  loadProjectLibrary,
  parseAndMigrateProjectLibrary,
  renameProjectInLibrary,
  restoreProjectLibraryFromBackup,
  saveProjectLibrary,
  switchActiveProject,
  updateProjectInLibrary,
  type StorageAdapter,
} from "../lib/studio/project-store";

function createMemoryStorage(initial: Record<string, string> = {}): StorageAdapter & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    async getItem(key) {
      return map.get(key) ?? null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

describe("local project library and persistence", () => {
  it("creates, switches, renames, duplicates, isolates, and deletes projects with cold-start restore", async () => {
    const storage = createMemoryStorage();
    const initialLoad = await loadProjectLibrary(storage);
    expect(initialLoad.corruptedError).toBeUndefined();
    expect(initialLoad.state.projects).toHaveLength(1);

    const createdBlank = createProjectInLibrary(initialLoad.state, {
      kind: "blank",
      name: "我的空白流程",
    });
    expect(createdBlank.project.root).toHaveLength(0);

    const createdSample = createProjectInLibrary(createdBlank.state, {
      kind: "sample",
    });
    const renamed = renameProjectInLibrary(
      createdSample.state,
      createdBlank.project.id,
      "重命名后的流程",
    );
    const duplicated = duplicateProjectInLibrary(renamed, createdBlank.project.id);
    const switched = switchActiveProject(duplicated.state, createdBlank.project.id);

    // Edit active project and verify sibling projects remain isolated
    const editedBlank = addBlockAtPath(getActiveProject(switched), [], "sleep");
    const updatedLibrary = updateProjectInLibrary(switched, editedBlank);

    await saveProjectLibrary(updatedLibrary, storage);

    const reloaded = await loadProjectLibrary(storage);
    expect(reloaded.corruptedError).toBeUndefined();
    expect(reloaded.state.schemaVersion).toBe(PROJECT_STORE_SCHEMA_VERSION);
    expect(reloaded.state.activeProjectId).toBe(createdBlank.project.id);
    expect(getActiveProject(reloaded.state).name).toBe("重命名后的流程");
    expect(getActiveProject(reloaded.state).root).toHaveLength(1);
    const siblingCopy = reloaded.state.projects.find(
      (p) => p.id === duplicated.project.id,
    );
    expect(siblingCopy?.root).toHaveLength(0);

    const afterDelete = deleteProjectInLibrary(
      reloaded.state,
      createdBlank.project.id,
    );
    expect(afterDelete.projects).toHaveLength(reloaded.state.projects.length - 1);
    expect(
      afterDelete.projects.some((p) => p.id === createdBlank.project.id),
    ).toBe(false);

    // Cannot delete the sole remaining project
    const oneLeft = createInitialLibrary();
    expect(() =>
      deleteProjectInLibrary(oneLeft, oneLeft.activeProjectId),
    ).toThrow(/至少保留一个项目/);
  });

  it("migrates legacy v0 payloads and preserves corrupted storage without silent overwrite", async () => {
    const legacyJson = JSON.stringify({
      activeProjectId: "legacy-1",
      projects: [
        {
          id: "legacy-1",
          name: "旧版项目",
          root: [{ id: "b1", type: "back" }],
        },
      ],
    });
    const migrated = parseAndMigrateProjectLibrary(legacyJson);
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.projects[0].targetVersion).toBe("6.8.0+");
    expect(migrated.projects[0].runtime).toBe("Rhino 2.0.0-SNAPSHOT");

    // Save a valid snapshot first, then corrupt primary key
    const storage = createMemoryStorage();
    await saveProjectLibrary(migrated, storage);
    const validRaw = storage.dump()[PROJECT_LIBRARY_STORAGE_KEY];
    await storage.setItem(PROJECT_LIBRARY_STORAGE_KEY, "{broken-json");

    const loaded = await loadProjectLibrary(storage);
    expect(loaded.corruptedError).toMatch(/有效 JSON/);
    expect(loaded.hasBackup).toBe(true);
    // Primary storage must NOT be overwritten on failed load
    expect(storage.dump()[PROJECT_LIBRARY_STORAGE_KEY]).toBe("{broken-json");
    expect(storage.dump()[PROJECT_LIBRARY_BACKUP_KEY]).toBe(validRaw);

    // Reject unknown future schemaVersion without overwriting
    await storage.setItem(
      PROJECT_LIBRARY_STORAGE_KEY,
      JSON.stringify({ ...migrated, schemaVersion: 99 }),
    );
    const futureLoad = await loadProjectLibrary(storage);
    expect(futureLoad.corruptedError).toMatch(/高于当前应用支持版本/);

    // Explicit backup restore recovers the last valid state
    const restored = await restoreProjectLibraryFromBackup(storage);
    expect(restored.projects[0].id).toBe("legacy-1");
  });

  it("rotates the previous valid snapshot into BACKUP_KEY on subsequent saves and preserves sibling references", async () => {
    const storage = createMemoryStorage();
    const initial = createInitialLibrary();
    const withSecond = createProjectInLibrary(initial, {
      kind: "blank",
      name: "第二个项目",
    }).state;
    await saveProjectLibrary(withSecond, storage);
    const v1Raw = storage.dump()[PROJECT_LIBRARY_STORAGE_KEY];

    // Sibling project reference stays intact when updating active project
    const siblingBefore = withSecond.projects[1];
    const edited = addBlockAtPath(getActiveProject(withSecond), [], "back");
    const v2State = updateProjectInLibrary(withSecond, edited);
    expect(v2State.projects[1]).toBe(siblingBefore);

    await saveProjectLibrary(v2State, storage);
    const v2Raw = storage.dump()[PROJECT_LIBRARY_STORAGE_KEY];
    expect(v2Raw).not.toBe(v1Raw);
    expect(storage.dump()[PROJECT_LIBRARY_BACKUP_KEY]).toBe(v1Raw);

    // Restoring backup rolls back to v1 (before the edit)
    const rolledBack = await restoreProjectLibraryFromBackup(storage);
    expect(getActiveProject(rolledBack).root).toHaveLength(0);
  });
});

describe("typed block editor MVP and codegen consistency", () => {
  it("supports adding, editing, duplicating, reordering, and deleting all linear MVP block types", () => {
    let project: Project = {
      id: "editor-mvp",
      name: "线性编辑测试",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [],
      modules: [],
    };

    for (const type of LINEAR_EDITABLE_BLOCK_TYPES) {
      project = addBlockAtPath(project, [], type);
    }
    expect(project.root).toHaveLength(LINEAR_EDITABLE_BLOCK_TYPES.length);

    const clickBlock = project.root.find((b) => b.type === "clickSelector")!;
    project = updateBlockParamsAtPath(project, [], clickBlock.id, {
      id: "com.demo:id/submit",
      timeout: 4200,
    });
    const sleepBlock = project.root.find((b) => b.type === "sleep")!;
    project = updateBlockParamsAtPath(project, [], sleepBlock.id, { ms: 2500 });

    const codeBeforeMove = generateCode(project);
    expect(codeBeforeMove).toContain('id("com.demo:id/submit").findOne(4200)');
    expect(codeBeforeMove).toContain("sleep(2500);");

    const firstId = project.root[0].id;
    project = moveBlockAtPath(project, [], firstId, "down");
    expect(project.root[1].id).toBe(firstId);

    project = duplicateBlockAtPath(project, [], sleepBlock.id);
    expect(project.root.filter((b) => b.type === "sleep")).toHaveLength(2);
    expect(new Set(project.root.map((b) => b.id)).size).toBe(project.root.length);

    project = deleteBlockAtPath(project, [], firstId);
    expect(project.root.some((b) => b.id === firstId)).toBe(false);

    const diagnostics = diagnoseScript(generateCode(project), emptyPlugins);
    expect(diagnostics.some((d) => d.code === "JS_PARSE_ERROR")).toBe(false);
  });

  it("edits nested control-flow slots and preserves read-only plugin/rawJs blocks", () => {
    let project: Project = {
      id: "nested-flow",
      name: "嵌套与只读保留",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [
        { id: "ocr-keep", type: "ocr", params: { engine: "paddle" } },
        { id: "raw-keep", type: "rawJs", params: { code: "log('manual');" } },
      ],
      modules: [],
    };

    project = addBlockAtPath(project, [], "if");
    const ifBlock = project.root.find((b) => b.type === "if")!;
    project = updateBlockParamsAtPath(project, [], ifBlock.id, {
      condition: "count > 0",
    });
    project = addBlockAtPath(
      project,
      [{ blockId: ifBlock.id, slot: "body" }],
      "sleep",
    );
    project = addBlockAtPath(
      project,
      [{ blockId: ifBlock.id, slot: "else" }],
      "back",
    );

    project = addBlockAtPath(project, [], "tryCatch");
    const tryBlock = project.root.find((b) => b.type === "tryCatch")!;
    project = addBlockAtPath(
      project,
      [{ blockId: tryBlock.id, slot: "catch" }],
      "home",
    );

    // Duplicating the container block must generate fresh IDs for nested children too
    project = duplicateBlockAtPath(project, [], ifBlock.id);
    expect(countProjectBlocks(project)).toBe(10);

    // Read-only blocks remain intact with original params
    const ocr = project.root.find((b) => b.id === "ocr-keep");
    const raw = project.root.find((b) => b.id === "raw-keep");
    expect(ocr?.params?.engine).toBe("paddle");
    expect(raw?.params?.code).toBe("log('manual');");

    const code = generateCode(project);
    expect(code).toContain("if (count > 0)");
    expect(code).toContain("ocr.paddle.recognizeText");
    expect(code).toContain("log('manual');");
    expect(code).toContain("} catch (error) {");

    // AI schema must still reject rawJs
    expect(aiProjectSchema.safeParse(project).success).toBe(false);
  });
});

describe("script export and AI candidate review/undo", () => {
  it("builds export payload matching preview code with unverified Rhino/device disclaimer", () => {
    const project: Project = {
      id: "demo-1",
      name: "日常签到",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [{ id: "w1", type: "waitForAccessibility" }],
      modules: [],
    };
    const code = generateCode(project);
    const payload = buildExportScriptPayload(project, code);

    expect(getScriptFilename(project)).toBe("demo-1.js");
    expect(payload.previewCode).toBe(code);
    expect(payload.annotatedScript).toContain("日常签到");
    expect(payload.annotatedScript).toContain("未经目标 Rhino 引擎或真机设备验证");
    expect(payload.annotatedScript.endsWith(code)).toBe(true);
  });

  it("supports reviewing, accepting, discarding, and one-step undoing an AI rewrite", () => {
    const before: Project = {
      id: "ai-review-proj",
      name: "原项目",
      targetVersion: "6.8.0+",
      runtime: "Rhino 2.0.0-SNAPSHOT",
      root: [{ id: "b1", type: "waitForAccessibility" }],
      modules: [],
    };
    const candidate: Project = {
      ...before,
      root: [
        { id: "b1", type: "waitForAccessibility" },
        { id: "b2", type: "clickSelector", params: { text: "领取", timeout: 3000 } },
      ],
    };

    const review = createAiCandidateReview(before, candidate, "增加点击领取步骤");
    const diff = summarizeProjectDiff(review.beforeProject, review.candidateProject);
    expect(diff.beforeRootCount).toBe(1);
    expect(diff.afterRootCount).toBe(2);

    const accepted = acceptAiCandidateReview(review);
    expect(accepted.updatedProject.root).toHaveLength(2);

    const undone = applyAiUndoSnapshot(
      accepted.updatedProject,
      accepted.undoSnapshot,
    );
    expect(undone.restoredProject?.root).toHaveLength(1);
    expect(undone.nextUndo).toBeNull();

    // Undo does not apply to a different project
    const otherProject: Project = { ...before, id: "other-project" };
    const mismatch = applyAiUndoSnapshot(otherProject, accepted.undoSnapshot);
    expect(mismatch.restoredProject).toBeNull();
  });
});
