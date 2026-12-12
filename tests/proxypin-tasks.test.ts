import { describe, expect, it } from "vitest";
import {
  extractFlows,
  extractResponseBodyText,
  extractTaskList,
  hostOf,
  isBusinessFlow,
  pathOf,
} from "../lib/mcp/proxypin";

const taskBody = JSON.stringify({
  code: "1711000",
  rs: {
    beanTask: {
      taskList: [
        {
          assignmentName: "双签领豆",
          assignmentDesc: "浏览页面 刮卡",
          subTask: { waitDuration: 0, doText: "去浏览" },
        },
        {
          assignmentName: "浏览页面挑选商品",
          assignmentDesc: "加购5个商品且浏览15秒",
          ext: { waitDuration: 15, doText: "去浏览" },
        },
        { assignmentDesc: "没有名字的任务应被丢弃" },
      ],
    },
  },
});

describe("proxypin task list", () => {
  it("extracts tasks from a paged response body", () => {
    const tasks = extractTaskList({ response: { body: { text: taskBody } } });
    expect(tasks).toHaveLength(2);
    expect(tasks[0]).toMatchObject({ name: "双签领豆", desc: "浏览页面 刮卡", waitSec: 0 });
    expect(tasks[1]).toMatchObject({ name: "浏览页面挑选商品", waitSec: 15, doText: "去浏览" });
  });

  it("returns an empty list for non-JSON or empty bodies", () => {
    expect(extractTaskList({ response: { body: { text: "<html></html>" } } })).toEqual([]);
    expect(extractTaskList({ response: { body: { text: "" } } })).toEqual([]);
    expect(extractTaskList(undefined)).toEqual([]);
  });

  it("reads response text from string and paged bodies", () => {
    expect(extractResponseBodyText({ response: { body: "plain" } })).toBe("plain");
    expect(extractResponseBodyText({ response: { body: { text: "paged" } } })).toBe("paged");
  });
});

describe("proxypin flow helpers", () => {
  it("maps host from raw payload or url", () => {
    const flows = extractFlows([
      {
        id: "a",
        method: "POST",
        url: "https://api.m.jd.com/client.action?functionId=x",
        host: "api.m.jd.com",
      },
      { id: "b", method: "GET", url: "https://img.example.com/a.png" },
    ]);
    expect(flows[0].host).toBe("api.m.jd.com");
    expect(flows[1].host).toBe("img.example.com");
  });

  it("filters static assets and telemetry, keeps business requests", () => {
    const [api, image, telemetry] = extractFlows([
      { id: "1", url: "https://api.m.jd.com/client.action?functionId=common_task_list" },
      { id: "2", url: "https://m7.360buyimg.com/img/a.png" },
      { id: "3", url: "https://mars.jd.com/log/sdk/v2" },
    ]);
    expect(isBusinessFlow(api)).toBe(true);
    expect(isBusinessFlow(image)).toBe(false);
    expect(isBusinessFlow(telemetry)).toBe(false);
  });

  it("derives path and host without throwing on relative urls", () => {
    expect(pathOf("https://a.com/x/y.js")).toBe("/x/y.js");
    expect(pathOf("/local/path?x=1")).toBe("/local/path");
    expect(hostOf("https://a.com/x")).toBe("a.com");
    expect(hostOf("not a url")).toBe("");
  });
});
