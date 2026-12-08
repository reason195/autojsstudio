# MCP 协议实现依据

本文记录本项目 MCP 客户端采用的官方协议依据。目标采用 Streamable HTTP，优先 `2026-07-28` stateless 版本，并兼容可识别的 `2025-11-25` initialize/session 旧版；版本和请求格式不能混用。

## Streamable HTTP

每条 2026-07-28 POST 请求必须使用 `Accept: application/json, text/event-stream`，携带 `MCP-Protocol-Version`；该值须与 body 中 `params._meta["io.modelcontextprotocol/protocolVersion"]` 完全相同。`_meta` 还携带 `io.modelcontextprotocol/clientInfo` 和 `io.modelcontextprotocol/clientCapabilities`。HTTP 镜像头 `Mcp-Method` 对所有请求必需；`tools/call`、`resources/read` 和 `prompts/get` 还须提供 `Mcp-Name`，取自请求的 `name` 或 `uri`。响应可以是 JSON 或 SSE。`UnsupportedProtocolVersionError` 列出服务端支持版本时，客户端应选共同支持的现代版本；不能将此错误误判为旧版。[1] [3]

### 工具参数的 `x-mcp-header`

若工具的 `inputSchema` 在属性上使用 `x-mcp-header`，客户端必须镜像该参数：头名是 `Mcp-Param-{标注名}`。扩展名须为合法且唯一的 HTTP field-name token；仅字符串、整数和布尔参数可标注，并须从根对象沿 `properties` 静态可达。无效工具定义应从工具列表排除。字符串原样传递，整数转十进制，布尔转小写文本。对非 ASCII、控制字符、前后空白或形如 `=?base64?...?=` 的值，需将 UTF-8 字节 Base64 编码为 `=?base64?{Base64EncodedValue}?=`。`Mcp-Name` 同样遵循安全编码。[1]

## 旧版本兼容

`2025-11-25` 及更早版本采用 `initialize` 握手，且传输存在 session 语义；与 2026-07-28 的每请求 metadata/stateless 语义不同。客户端先发现代请求；只有收到了不是现代 JSON-RPC 错误的 4xx，才可将服务判为旧版并进入初始化/session 路径。现代 JSON-RPC 错误（如版本不支持）应保留在现代流程中处理。[2] [3]

## 工具发现与逐次调用确认

工具由 `tools/list` 发现，定义包含名称、描述与 JSON Schema `inputSchema`；通过 `tools/call` 发送工具名和参数。服务器结果可能带 `isError`。客户端应在调用前展示输入，敏感操作征求用户确认，设置超时并校验结果。AutoJs6 Mobile Studio 会在每次调用前显示 Bridge URL、工具名与完整参数；脚本执行另显示脚本文本和目标路径。AI 不会得到或调用任何 MCP 工具。[4]

## 来源

[1]: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http "MCP Streamable HTTP Transport"
[2]: https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning "MCP Versioning and Compatibility"
[3]: https://modelcontextprotocol.io/specification/2025-11-25/basic/transports/streamable-http "MCP Streamable HTTP Transport 2025-11-25"
[4]: https://modelcontextprotocol.io/specification/2026-07-28/server/tools "MCP Server Tools"


## 2025-11-25 initialize/session 细节

旧版连接的首个请求是 JSON-RPC `initialize`，参数包含 `protocolVersion`、`capabilities` 和 `clientInfo`；initialize 响应确认协商版本及服务端能力。成功后客户端发送 `notifications/initialized`，再进入工具操作。旧版 HTTP 客户端在 initialize 之后的所有请求都必须携带 `MCP-Protocol-Version`。若 initialize 响应带 `MCP-Session-Id`，之后每个 HTTP 请求都必须带该 session header。每条 JSON-RPC 消息使用 POST；请求声明 `Accept: application/json, text/event-stream`，并同时支持 JSON 和 SSE 响应。[5] [6]

本客户端把旧版兼容做成用户显式选择的初始化流程，而非在现代请求失败后静默自动回退；确认预览会列出 initialize、initialized notification 与 tools/list 这组请求。已知的 2024-11-05 HTTP+SSE 旧传输不属于此兼容范围。[6]

[5]: https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle "MCP Lifecycle 2025-11-25"
[6]: https://modelcontextprotocol.io/specification/2025-11-25/basic/transports "MCP Transports 2025-11-25"
