#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only

import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import type { ToolDefinition } from "./tool-types.ts";
import { balanceSheetTool } from "./tools/balance-sheet.ts";
import { createAccountTool } from "./tools/create-account.ts";
import { createTransactionTool } from "./tools/create-transaction.ts";
import { findAccountTool } from "./tools/find-account.ts";
import { getAccountBalanceTool } from "./tools/get-account-balance.ts";
import { incomeStatementTool } from "./tools/income-statement.ts";
import { listAccountsTool } from "./tools/list-accounts.ts";
import { listBooksTool } from "./tools/list-books.ts";
import { reconcileSplitTool } from "./tools/reconcile-split.ts";
import { searchTransactionsTool } from "./tools/search-transactions.ts";
import { trialBalanceTool } from "./tools/trial-balance.ts";

export const TOOLS: readonly ToolDefinition[] = [
  listBooksTool,
  listAccountsTool,
  findAccountTool,
  searchTransactionsTool,
  getAccountBalanceTool,
  trialBalanceTool,
  balanceSheetTool,
  incomeStatementTool,
  createAccountTool,
  createTransactionTool,
  reconcileSplitTool,
];

export function createServer(): McpServer {
  const server = new McpServer({ name: "saldima-mcp", version: "0.1.0" });
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.inputSchema },
      tool.handler,
    );
  }
  return server;
}

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error("saldima-mcp: fatal error", error);
    process.exit(1);
  });
}
