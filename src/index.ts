#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  const server = createServer();
  await server.connect(new StdioServerTransport());
  // stdout carries the protocol, so log to stderr only
  console.error("ardupilot-log-mcp ready (stdio)");
}

main().catch((e) => {
  console.error("fatal:", e);
  process.exit(1);
});
