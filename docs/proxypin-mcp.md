# ProxyPin MCP 接入说明

依据：ProxyPin 官方仓库 `SKILL.md`（<https://github.com/wanghongenpin/proxypin/blob/main/SKILL.md>）。本项目按该文档暴露的工具名调用，不自行发明工具。

## 连接

- ProxyPin 桌面端默认监听 `http://127.0.0.1:9127/mcp`（loopback、无认证）。
- 如果 9127 被占用，ProxyPin 会改用随机端口；以应用设置面板显示的地址为准。
- Android 真机不能直接访问电脑的 `127.0.0.1`。请填写电脑在局域网中的地址（例如 `http://192.168.1.6:9127/mcp`），并确保防火墙允许该端口。
- 设备页在 endpoint 包含 `:9127` 或工具列表含 `get_proxy_status` 时，自动显示“抓包工作台”。

## 已接入的快捷操作

| 操作 | MCP 工具 | 说明 |
| --- | --- | --- |
| 代理状态 | `get_proxy_status` | 确认 ProxyPin 是否运行、MCP 是否可达 |
| 实时流量 | `list_flows` | 读取实时捕获缓冲区，默认取最近 30 条 |
| 搜索 | `search_flows` / `list_flows` | 有 `search_flows` 时搜索正文，否则按 URL 关键字过滤 |
| 历史会话 | `list_histories` | 选择历史会话后，后续查询带 `history_id` |
| 流量详情 | `get_flow_detail` | 查看请求/响应头与截断后的正文 |
| 重放 | `replay_flow` | 对当前 flow 重放 |
| 导出 cURL | `export_flow_curl` | 导出可复制的 cURL |
| 生成代码 | `generate_code` | 支持 `fetch` 与 `python` |
| 清空会话 | `clear_session` | 清空实时捕获缓冲区（破坏性） |

## 边界

- 实时缓冲区只保留最近约 1000 条；找不到时请重新触发请求或改查历史会话。
- 正文搜索只搜索正文；二进制和超大正文会被 ProxyPin 跳过。
- `Authorization`、`Cookie`、`Set-Cookie` 默认脱敏；本项目不会要求关闭脱敏。
- 规则写入（`create_rewrite`、`create_redirect`、`create_script`、host filter 等）已出现在通用工具列表中，可直接在“工具清单”里编辑参数调用。按当前产品选择，调用不再逐次确认。
- 本项目只做 MCP 客户端，不包含 ProxyPin 本体，也不代理其证书安装或系统代理配置。
