import { z } from "zod";
import { ALL_BLOCK_TYPES, type Block, type Project } from "../autojs/models";
import { isRecord } from "../shared/guards";
import { sampleProject } from "./sample-project";

export const PROJECT_STORE_SCHEMA_VERSION = 1 as const;
export const PROJECT_LIBRARY_STORAGE_KEY = "autojsstudio.projects.library.v1";
export const PROJECT_LIBRARY_BACKUP_KEY = "autojsstudio.projects.library.backup.v1";

export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export type ProjectLibraryState = {
  schemaVersion: typeof PROJECT_STORE_SCHEMA_VERSION;
  activeProjectId: string;
  projects: Project[];
};

export type LoadProjectLibraryResult = {
  state: ProjectLibraryState;
  corruptedError?: string;
  hasBackup: boolean;
};

export class ProjectStoreCorruptedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectStoreCorruptedError";
  }
}

const paramValueSchema = z.union([
  z.string().max(20_000),
  z.number().finite(),
  z.boolean(),
  z.undefined(),
]);

export const blockSchema: z.ZodType<Block> = z.lazy(() =>
  z.object({
    id: z.string().trim().min(1).max(80),
    type: z.enum(ALL_BLOCK_TYPES),
    params: z.record(z.string(), paramValueSchema).optional(),
    body: z.array(blockSchema).max(200).optional(),
    else: z.array(blockSchema).max(200).optional(),
    catch: z.array(blockSchema).max(200).optional(),
  }),
);

export const projectModuleSchema = z.object({
  name: z.string().trim().min(1).max(80),
  params: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  blocks: z.array(blockSchema).max(200),
});

export const projectSchema: z.ZodType<Project> = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  targetVersion: z.literal("6.8.0+"),
  runtime: z.literal("Rhino 2.0.0-SNAPSHOT"),
  root: z.array(blockSchema).max(200),
  modules: z.array(projectModuleSchema).max(40),
});

export const projectLibraryV1Schema = z.object({
  schemaVersion: z.literal(PROJECT_STORE_SCHEMA_VERSION),
  activeProjectId: z.string().trim().min(1),
  projects: z.array(projectSchema).min(1).max(100),
});

export function cloneProject(project: Project): Project {
  return JSON.parse(JSON.stringify(project)) as Project;
}

export function createInitialLibrary(): ProjectLibraryState {
  const initial = cloneProject(sampleProject);
  return {
    schemaVersion: PROJECT_STORE_SCHEMA_VERSION,
    activeProjectId: initial.id,
    projects: [initial],
  };
}

function uniqueProjectId(base: string, existingIds: Set<string>): string {
  const sanitized =
    base
      .trim()
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "project";
  if (!existingIds.has(sanitized)) return sanitized;
  let counter = 2;
  while (existingIds.has(`${sanitized}-${counter}`)) {
    counter += 1;
  }
  return `${sanitized}-${counter}`.slice(0, 60);
}

function uniqueProjectName(base: string, existingNames: Set<string>): string {
  const trimmed = base.trim().slice(0, 80) || "未命名项目";
  if (!existingNames.has(trimmed)) return trimmed;
  let counter = 2;
  while (existingNames.has(`${trimmed} (${counter})`)) {
    counter += 1;
  }
  return `${trimmed} (${counter})`.slice(0, 80);
}

export function createProjectInLibrary(
  state: ProjectLibraryState,
  options: { kind: "blank" | "sample"; name?: string },
): { state: ProjectLibraryState; project: Project } {
  const existingIds = new Set(state.projects.map((p) => p.id));
  const existingNames = new Set(state.projects.map((p) => p.name));
  const baseName =
    options.name?.trim() ||
    (options.kind === "sample" ? sampleProject.name : "空白自动化项目");
  const name = uniqueProjectName(baseName, existingNames);
  const id = uniqueProjectId(
    options.kind === "sample" ? "checkin-flow" : "flow",
    existingIds,
  );
  const project: Project =
    options.kind === "sample"
      ? { ...cloneProject(sampleProject), id, name }
      : {
          id,
          name,
          targetVersion: "6.8.0+",
          runtime: "Rhino 2.0.0-SNAPSHOT",
          root: [],
          modules: [],
        };

  return {
    project,
    state: {
      schemaVersion: PROJECT_STORE_SCHEMA_VERSION,
      activeProjectId: project.id,
      projects: [project, ...state.projects],
    },
  };
}

export function switchActiveProject(
  state: ProjectLibraryState,
  projectId: string,
): ProjectLibraryState {
  if (!state.projects.some((p) => p.id === projectId)) {
    throw new Error("未找到要切换的项目。");
  }
  return {
    ...state,
    activeProjectId: projectId,
  };
}

export function renameProjectInLibrary(
  state: ProjectLibraryState,
  projectId: string,
  nextName: string,
): ProjectLibraryState {
  const name = nextName.trim();
  if (!name) throw new Error("项目名称不能为空。");
  if (name.length > 80) throw new Error("项目名称不能超过 80 个字符。");
  if (!state.projects.some((p) => p.id === projectId)) {
    throw new Error("未找到要重命名的项目。");
  }
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId ? { ...cloneProject(p), name } : p,
    ),
  };
}

export function duplicateProjectInLibrary(
  state: ProjectLibraryState,
  projectId: string,
): { state: ProjectLibraryState; project: Project } {
  const source = state.projects.find((p) => p.id === projectId);
  if (!source) throw new Error("未找到要复制的项目。");
  const existingIds = new Set(state.projects.map((p) => p.id));
  const existingNames = new Set(state.projects.map((p) => p.name));
  const copy: Project = {
    ...cloneProject(source),
    id: uniqueProjectId(`${source.id}-copy`, existingIds),
    name: uniqueProjectName(`${source.name} 副本`, existingNames),
  };
  return {
    project: copy,
    state: {
      schemaVersion: PROJECT_STORE_SCHEMA_VERSION,
      activeProjectId: copy.id,
      projects: [copy, ...state.projects],
    },
  };
}

export function deleteProjectInLibrary(
  state: ProjectLibraryState,
  projectId: string,
): ProjectLibraryState {
  if (!state.projects.some((p) => p.id === projectId)) {
    throw new Error("未找到要删除的项目。");
  }
  if (state.projects.length <= 1) {
    throw new Error("至少保留一个项目；请先新建其他项目后再删除当前项目。");
  }
  const remaining = state.projects.filter((p) => p.id !== projectId);
  const nextActiveId =
    state.activeProjectId === projectId
      ? remaining[0].id
      : state.activeProjectId;
  return {
    schemaVersion: PROJECT_STORE_SCHEMA_VERSION,
    activeProjectId: nextActiveId,
    projects: remaining,
  };
}

export function updateProjectInLibrary(
  state: ProjectLibraryState,
  updated: Project,
): ProjectLibraryState {
  const validated = projectSchema.parse(updated);
  const exists = state.projects.some((p) => p.id === validated.id);
  const cloned = cloneProject(validated);
  const nextProjects = exists
    ? state.projects.map((p) => (p.id === validated.id ? cloned : p))
    : [cloned, ...state.projects];
  return {
    schemaVersion: PROJECT_STORE_SCHEMA_VERSION,
    activeProjectId: validated.id,
    projects: nextProjects,
  };
}

export function getActiveProject(state: ProjectLibraryState): Project {
  return (
    state.projects.find((p) => p.id === state.activeProjectId) ??
    state.projects[0]
  );
}

function normalizeLegacyProject(raw: unknown, index: number): unknown {
  if (!isRecord(raw)) return raw;
  return {
    ...raw,
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `migrated-${index + 1}`,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : `迁移项目 ${index + 1}`,
    targetVersion: raw.targetVersion ?? "6.8.0+",
    runtime: raw.runtime ?? "Rhino 2.0.0-SNAPSHOT",
    root: Array.isArray(raw.root) ? raw.root : [],
    modules: Array.isArray(raw.modules) ? raw.modules : [],
  };
}

export function parseAndMigrateProjectLibrary(raw: string): ProjectLibraryState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ProjectStoreCorruptedError(
      "本地项目库数据不是有效 JSON，已停止覆盖以保护原存储。",
    );
  }

  // Legacy array of projects (v0)
  if (Array.isArray(parsed)) {
    const migratedProjects = z
      .array(projectSchema)
      .min(1)
      .max(100)
      .safeParse(parsed.map(normalizeLegacyProject));
    if (!migratedProjects.success) {
      throw new ProjectStoreCorruptedError(
        "旧版项目数组数据结构损坏，无法迁移。",
      );
    }
    return {
      schemaVersion: PROJECT_STORE_SCHEMA_VERSION,
      activeProjectId: migratedProjects.data[0].id,
      projects: migratedProjects.data,
    };
  }

  if (!isRecord(parsed)) {
    throw new ProjectStoreCorruptedError("本地项目库格式无效，已保留原数据。");
  }

  const version = parsed.schemaVersion;
  if (version === undefined || version === 0) {
    const rawProjects = Array.isArray(parsed.projects)
      ? parsed.projects.map(normalizeLegacyProject)
      : [];
    const candidate = {
      schemaVersion: PROJECT_STORE_SCHEMA_VERSION,
      activeProjectId:
        typeof parsed.activeProjectId === "string" && parsed.activeProjectId.trim()
          ? parsed.activeProjectId.trim()
          : (rawProjects[0] as { id?: string } | undefined)?.id ?? "",
      projects: rawProjects,
    };
    const migrated = projectLibraryV1Schema.safeParse(candidate);
    if (!migrated.success) {
      throw new ProjectStoreCorruptedError(
        `旧版项目库迁移失败：${migrated.error.issues[0]?.message ?? "结构不匹配"}`,
      );
    }
    return ensureValidActiveProject(migrated.data);
  }

  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new ProjectStoreCorruptedError(
      "本地项目库 schemaVersion 无效，已停止写入以防数据丢失。",
    );
  }

  if (version > PROJECT_STORE_SCHEMA_VERSION) {
    throw new ProjectStoreCorruptedError(
      `本地项目库版本（v${version}）高于当前应用支持版本（v${PROJECT_STORE_SCHEMA_VERSION}），已停止自动覆盖。`,
    );
  }

  if (version !== PROJECT_STORE_SCHEMA_VERSION) {
    throw new ProjectStoreCorruptedError(
      `不支持的本地项目库版本（v${version}）。`,
    );
  }

  const validated = projectLibraryV1Schema.safeParse(parsed);
  if (!validated.success) {
    throw new ProjectStoreCorruptedError(
      `本地项目库校验失败：${validated.error.issues[0]?.message ?? "结构不匹配"}`,
    );
  }

  return ensureValidActiveProject(validated.data);
}

function ensureValidActiveProject(
  state: ProjectLibraryState,
): ProjectLibraryState {
  const hasActive = state.projects.some((p) => p.id === state.activeProjectId);
  if (hasActive) return state;
  return {
    ...state,
    activeProjectId: state.projects[0].id,
  };
}

export async function loadProjectLibrary(
  storage: StorageAdapter,
): Promise<LoadProjectLibraryResult> {
  const raw = await storage.getItem(PROJECT_LIBRARY_STORAGE_KEY);
  const backupRaw = await storage.getItem(PROJECT_LIBRARY_BACKUP_KEY);
  let hasBackup = false;
  if (backupRaw) {
    try {
      parseAndMigrateProjectLibrary(backupRaw);
      hasBackup = true;
    } catch {
      hasBackup = false;
    }
  }

  if (raw === null) {
    return {
      state: createInitialLibrary(),
      hasBackup,
    };
  }

  try {
    const state = parseAndMigrateProjectLibrary(raw);
    return { state, hasBackup };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "本地项目数据读取失败，已保护原存储。";
    return {
      state: createInitialLibrary(),
      corruptedError: message,
      hasBackup,
    };
  }
}

export async function restoreProjectLibraryFromBackup(
  storage: StorageAdapter,
): Promise<ProjectLibraryState> {
  const backupRaw = await storage.getItem(PROJECT_LIBRARY_BACKUP_KEY);
  if (!backupRaw) {
    throw new Error("未找到可用的本地备份。");
  }
  const state = parseAndMigrateProjectLibrary(backupRaw);
  await saveProjectLibrary(state, storage);
  return state;
}

export async function saveProjectLibrary(
  state: ProjectLibraryState,
  storage: StorageAdapter,
): Promise<void> {
  const validated = projectLibraryV1Schema.parse(state);
  const serialized = JSON.stringify(validated);

  // Rotate the previous valid primary payload into BACKUP_KEY before writing the new one.
  const previousRaw = await storage.getItem(PROJECT_LIBRARY_STORAGE_KEY);
  let previousValid = false;
  if (previousRaw) {
    try {
      parseAndMigrateProjectLibrary(previousRaw);
      previousValid = true;
    } catch {
      previousValid = false;
    }
  }

  if (previousValid && previousRaw) {
    await storage.setItem(PROJECT_LIBRARY_BACKUP_KEY, previousRaw);
  } else if (!previousRaw) {
    // First-ever save: seed a valid backup snapshot alongside the primary payload.
    await storage.setItem(PROJECT_LIBRARY_BACKUP_KEY, serialized);
  } else {
    // Primary was corrupted; preserve any existing valid backup, or seed if missing.
    const existingBackup = await storage.getItem(PROJECT_LIBRARY_BACKUP_KEY);
    if (!existingBackup) {
      await storage.setItem(PROJECT_LIBRARY_BACKUP_KEY, serialized);
    }
  }

  await storage.setItem(PROJECT_LIBRARY_STORAGE_KEY, serialized);
}
