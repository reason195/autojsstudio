import type { McpClient, McpTool, ProtocolMode } from "./client";

export type McpSession = {
  client: McpClient;
  tools: McpTool[];
  mode: ProtocolMode;
  protocolVersion: string;
  endpoint: string;
};
