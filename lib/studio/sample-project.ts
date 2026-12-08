import type { Project } from "../autojs/models";

export const sampleProject: Project = {
  id: "checkin-flow",
  name: "频道签到与弹窗处理",
  targetVersion: "6.8.0+",
  runtime: "Rhino 2.0.0-SNAPSHOT",
  root: [
    { id: "accessibility", type: "waitForAccessibility" },
    {
      id: "open-checkin",
      type: "clickSelector",
      params: { text: "签到", timeout: 5000 },
    },
    { id: "read-timer", type: "ocr", params: { engine: "rapid" } },
    { id: "wait-view", type: "sleep", params: { ms: 15000 } },
    {
      id: "close-popup",
      type: "clickSelector",
      params: { desc: "关闭", timeout: 2000 },
    },
  ],
  modules: [],
};
