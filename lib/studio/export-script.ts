import type { Project } from "../autojs/models";

export type ExportedScriptPayload = {
  filename: string;
  projectName: string;
  projectId: string;
  previewCode: string;
  annotatedScript: string;
  disclaimer: string;
};

export const SCRIPT_EXPORT_DISCLAIMER =
  "此脚本由 AutoJs6 Mobile Studio 预览导出，未经目标 Rhino 引擎或真机设备验证；导出操作不会触发 MCP、设备写入或脚本运行。";

export function getScriptFilename(project: Project): string {
  const source = project.id?.trim() || project.name?.trim() || "autojs-script";
  const slug = source
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return `${slug || "autojs-script"}.js`;
}

export function buildExportScriptPayload(
  project: Project,
  previewCode: string,
): ExportedScriptPayload {
  const filename = getScriptFilename(project);
  const safeName = project.name.replace(/[\r\n]+/g, " ").trim() || project.id;
  const header = [
    `// 项目：${safeName} (${project.id})`,
    `// 文件名：${filename}`,
    "// 提示：未经目标 Rhino 引擎或真机设备验证",
    "",
  ].join("\n");

  return {
    filename,
    projectName: safeName,
    projectId: project.id,
    previewCode,
    annotatedScript: `${header}${previewCode}`,
    disclaimer: SCRIPT_EXPORT_DISCLAIMER,
  };
}
