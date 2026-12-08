import type { Project } from "../autojs/models";
import { countProjectBlocks } from "./block-editor";
import { cloneProject } from "./project-store";

export type AiCandidateReview = {
  projectId: string;
  summary: string;
  beforeProject: Project;
  candidateProject: Project;
};

export type AiUndoSnapshot = {
  projectId: string;
  summary: string;
  previousProject: Project;
};

export type ProjectDiffSummary = {
  beforeRootCount: number;
  afterRootCount: number;
  beforeTotalCount: number;
  afterTotalCount: number;
  beforeTypes: string[];
  afterTypes: string[];
};

export function summarizeProjectDiff(
  before: Project,
  after: Project,
): ProjectDiffSummary {
  return {
    beforeRootCount: before.root.length,
    afterRootCount: after.root.length,
    beforeTotalCount: countProjectBlocks(before),
    afterTotalCount: countProjectBlocks(after),
    beforeTypes: before.root.map((b) => b.type),
    afterTypes: after.root.map((b) => b.type),
  };
}

export function createAiCandidateReview(
  beforeProject: Project,
  candidateProject: Project,
  summary: string,
): AiCandidateReview {
  return {
    projectId: beforeProject.id,
    summary,
    beforeProject: cloneProject(beforeProject),
    candidateProject: cloneProject(candidateProject),
  };
}

export function acceptAiCandidateReview(review: AiCandidateReview): {
  updatedProject: Project;
  undoSnapshot: AiUndoSnapshot;
} {
  return {
    updatedProject: cloneProject(review.candidateProject),
    undoSnapshot: {
      projectId: review.projectId,
      summary: review.summary,
      previousProject: cloneProject(review.beforeProject),
    },
  };
}

export function applyAiUndoSnapshot(
  currentProject: Project,
  undo: AiUndoSnapshot | null,
): { restoredProject: Project | null; nextUndo: AiUndoSnapshot | null } {
  if (!undo || undo.projectId !== currentProject.id) {
    return { restoredProject: null, nextUndo: undo };
  }
  return {
    restoredProject: cloneProject(undo.previousProject),
    nextUndo: null,
  };
}
