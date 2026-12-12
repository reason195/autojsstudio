# 真机运行三个京东活动脚本 + 抓包分析（2026-12-13 05:29–05:36，第二轮）

环境：OnePlus 12（CPH2581，1440×3168，Android 17 / API 37），
AutoJs6 MCP Bridge `192.168.1.6:9637`（legacy 2025-11-25），ProxyPin MCP `192.168.1.6:9127`（modern，9099，SSL 拦截开启）。
脚本来自设备真实目录 `/sdcard/脚本`，通过 MCP `script_run_file` 原样执行，未做修改。
**注意：MCP 客户端名决定配对指纹**，新名字（如 suite2）会触发 PAIRING_REQUIRED；复用已配对的 `p` 才能自动执行。

## 最新结论（第三轮：严格串行，05:43–05:51）

三个脚本改为「一个跑完 → stop_all → 清空抓包会话 → 再跑下一个」，互不抢屏幕。

| 脚本 | 时长 | 结果 | 关键证据 |
| --- | --- | --- | --- |
| jd_9.9包邮_v2.33 | 122.8s | **SUCCESS** | 进 9.9 页 →「天天砸金蛋」浮层，做任务 6 次 / 跳过 11 个 / 下滚 5 次；98 条流量，functionId：`queryInteractiveRewardInfo`、`interact_pre_executor`、`interact_executor`、`luban_executeWorkflow_cheap`；host 以 `ms.jr.jd.com×23`、`jdqd.jd.com×13` 为主 |
| jd_国补超补_v2.9.6 | >200s（我截停） | **有效运行** | 进入任务浮层跑 10+ 轮，完成 5 个任务、约 +5 京豆，卡在「点击5个商品可领京豆 5/6」；97 条流量，functionId：**`common_task_list`×2、`common_do_task`×3**、`sku_interp_attrs`×3、`wareBusiness`、`aigc_guide` |
| jd_秒杀 v5.3 | 48.9s | **FAILED** | 入口 `id("homeSignButton")` / `beanContainer.compass("c0")` /「赚更多京豆」全部未命中；窗口内仅 17 条流量、无任何业务接口 → 确实没进页面 |

由此修正前两轮的判断：
- 9.9 脚本**可用**；偶尔 FAILED 是因为首页卡片文案变成「9.9包邮, 1元特价」而脚本按固定文案匹配（上一轮 8.5s 就退出就是这种）。
- 国补脚本**可用**，任务接口是 `common_task_list` + `common_do_task`；之前的「没进入活动页」有时是真的点到了商品详情（`ProductDetailActivity`）。
- 秒杀脚本**不可用**：入口全部依赖控件 ID/罗盘，首页 icon 与「赚更多京豆」兜底也失效。

> 下面 §1–§3 是更早「重叠跑」的记录，结论已被本节取代，仅留作对照。

## 0. 抓包前置检查

`get_proxy_status` 返回 `recording:true`，但设备上**没有 tun/ppp 接口**，`list_flows` 最新流量停在两小时前。
打开 ProxyPin（`com.network.proxy`）浮钮是 ▶（未开始），点成 ■ 后才真正开始捕获。
→ **`recording` 只是 App 内开关状态，不代表 VPN 在跑**；先看有没有新 flow 再谈分析。

## 1. 三个脚本本轮的实测结果（来自各自 .log）

### jd_9.9包邮_v2.33.js —— 实际可用（跑了 34 轮，被我手动停）
```
05:29:56 启动 → 进 9.9 包邮页
· 4 次试点都没打开浮层, 当前=9.9包邮页面
· 试点 (914,1716) / (969,1731)
05:36:18 · 已进入任务浮层「天天砸金蛋」 结果=done_reopened
[round 33] 扫描到 1 个任务 → [round 34] 本轮不在任务浮层, 原地恢复
```
- 上一轮看到的 `compass("p3") 不可用` 只是**单次定位失败**，脚本自己有坐标试点兜底，最终进了浮层并连续做任务。
- 运行时 >150s，`script_run_file` 默认 60s 会返回 running，需要 `waitForCompletion:false` + 轮询或加大 `timeoutMs`。

### jd_国补超补_v2.9.6.js —— 页面其实进去了，脚本判定错了
```
05:32:46 找到「国家补贴×超级补贴」卡片 (罗盘 c1), 点击
05:34:16 点了卡片但没进入活动页 (com.jingdong.app.mall/com.jingdong.app.mall.WebActivity)
05:34:52 同上 → 05:34:54 未能打开任务浮层, 脚本结束
```
同时段抓到的真实请求：
```
21:34:57 GET pro.m.jd.com /mall/active/<国补活动ID> 200
21:34:58 GET pro.m.jd.com /mall/active/<国补活动ID> 200
```
- 第 3、4 次点击已经进了 **WebActivity**，并加载了国补活动 H5；脚本仍判定「没进入活动页」→ **判定逻辑依赖 currentActivity，而京东活动页是 WebActivity/H5 路由**，误判导致提前退出。

### jd_秒杀 v5.3.js —— 卡在「天天领豆」入口 + 服务端限流
```
05:35:28 [步骤1] 查找并点击「点击领取」→ 未出现（可能已领）
05:35:33 [步骤2] 检查签到 → 未检测到独立签到按钮
05:35:38 [步骤3] 寻找 id("homeSignButton") 或 beanContainer.compass("c0") 进入天天领豆
05:35:46 未命中控件ID，回退点击「赚更多京豆」
05:36:07 FAILED 进不了天天领豆页
```
同窗口抓到的签到接口返回（真实响应体）：
```json
POST https://api.m.jd.com/api?functionId=jxzy_active_querySign → 200
{"traceId":"11272794.77561.…","code":3004,"msg":"活动太火爆，请稍后再试！"}
```
- 入口定位失败 + **服务端 3004 限流** 双重原因；不是纯 UI 问题。

## 2. 本轮抓到的真实接口 / 页面（证据链接）

| 类型 | 地址 | 说明 |
| --- | --- | --- |
| 国补活动页 | `pro.m.jd.com/mall/active/<id>` | 国补×超补 H5，脚本点击后实际加载（05:34:57/58 两次 200） |
| 互动任务页 | `pro.m.jd.com/mall/active/<id>/index` | 天天砸金蛋/任务浮层 H5（05:36:28 加载） |
| 任务预执行 | `api.m.jd.com/client.action?functionId=interact_pre_executor` | 打开任务前预热 |
| 任务执行 | `api.m.jd.com/client.action?functionId=interact_executor` | 做任务 |
| 奖励查询 | `api.m.jd.com/client.action?functionId=queryInteractiveRewardInfo` | 领奖/查奖 |
| 工作流 | `api.m.jd.com/client.action?functionId=luban_executeWorkflow_cheap` | 鲁班工作流（活动编排） |
| 签到查询 | `api.m.jd.com/api?functionId=jxzy_active_querySign` | 返回 3004 风控限流 |
| 埋点/监控 | `h5speed.m.jd.com/event/*`、`pingou_webmonitor_biz`、`uranus.jd.com/log` | H5 性能与监控 |

补充：本轮顶层域名分布（约 3 分钟）：`storage.360buyimg.com`（图片）、`api.m.jd.com`、`sgm-m/sgm-w.jd.com`（H5 网关）、
`h5speed.m.jd.com`、`uranus.jd.com`、`mars.jd.com`、`pro.m.jd.com`。`list_flows` 最多只回 100 条，长跑脚本会滚动覆盖前面的窗口，
需要按脚本起止时间即时取样。

## 3. 对 App 的改进（已提交）

`lib/studio/tap-builder.ts` 生成的点击步骤由「单选择器一次 findOne」改为**逐级回退**：
主选择器 → `desc()` → `text()` → `textContains(前 12 字)` → `id()`，每步独立 try/catch，全失败才走「找不到」策略。
对应这次真机上「同一控件在不同页面状态下只剩 desc 或只剩 text」的情况。

## 4. 结论与待办

- 9.9 脚本能跑；国补脚本能进活动页但**判定逻辑要改成内容特征**（出现「立即领取/补贴价」等），不要用 currentActivity。
- 秒杀脚本的入口回退链需要扩：`homeSignButton` → `beanContainer.compass` → 首页「秒杀」图标 → 搜索「秒杀」；
  同时要对 `code:3004 活动太火爆` 做退避重试，而不是直接 FAILED。
- 抓包侧：京东活动大量是 H5（`pro.m.jd.com` + `h5speed`），业务动作走 `api.m.jd.com` 的 `interact_*` / `luban_*`；
  需要抓完整序列时，按「清空会话 → 单脚本 → 立即取 100 条」的节奏做，避免被滚动覆盖。
- [ ] App：点屏录制遇到 H5 只暴露容器节点时，优先用比例坐标点击（已有 ratio 兜底，可再加「容器内文字定位」）。
