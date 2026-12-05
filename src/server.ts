#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only

import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import type { ToolDefinition } from "./tool-types.ts";
import { approveScheduledInstanceTool } from "./tools/approve-scheduled-instance.ts";
import { balanceSheetTool } from "./tools/balance-sheet.ts";
import { checkDueScheduledTransactionsTool } from "./tools/check-due-scheduled-transactions.ts";
import { completeStatementReconciliationTool } from "./tools/complete-statement-reconciliation.ts";
import { convertMoneyTool } from "./tools/convert-money.ts";
import { createAccountTool } from "./tools/create-account.ts";
import { createBookTool } from "./tools/create-book.ts";
import { createBudgetTool } from "./tools/create-budget.ts";
import { createPriceTool } from "./tools/create-price.ts";
import { createScheduledTransactionTool } from "./tools/create-scheduled-transaction.ts";
import { createStatementTool } from "./tools/create-statement.ts";
import { createTransactionTool } from "./tools/create-transaction.ts";
import { findAccountTool } from "./tools/find-account.ts";
import { getAccountBalanceTool } from "./tools/get-account-balance.ts";
import { getBudgetTool } from "./tools/get-budget.ts";
import { getStatementTool } from "./tools/get-statement.ts";
import { importOfxTool } from "./tools/import-ofx.ts";
import { importQifTool } from "./tools/import-qif.ts";
import { importSimplefinTransactionsTool } from "./tools/import-simplefin-transactions.ts";
import { importTransactionTool } from "./tools/import-transaction.ts";
import { incomeStatementTool } from "./tools/income-statement.ts";
import { linkSimplefinAccountTool } from "./tools/link-simplefin-account.ts";
import { listAccountsTool } from "./tools/list-accounts.ts";
import { listBooksTool } from "./tools/list-books.ts";
import { listBudgetsTool } from "./tools/list-budgets.ts";
import { listPricesTool } from "./tools/list-prices.ts";
import { listScheduledTransactionsTool } from "./tools/list-scheduled-transactions.ts";
import { listSimplefinAccountsTool } from "./tools/list-simplefin-accounts.ts";
import { listStatementsTool } from "./tools/list-statements.ts";
import { reconcileSplitTool } from "./tools/reconcile-split.ts";
import { searchTransactionsTool } from "./tools/search-transactions.ts";
import { setBudgetAmountTool } from "./tools/set-budget-amount.ts";
import { skipScheduledInstanceTool } from "./tools/skip-scheduled-instance.ts";
import { trialBalanceTool } from "./tools/trial-balance.ts";

export const TOOLS: readonly ToolDefinition[] = [
  listBooksTool,
  createBookTool,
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
  createStatementTool,
  listStatementsTool,
  getStatementTool,
  importTransactionTool,
  importOfxTool,
  importQifTool,
  completeStatementReconciliationTool,
  listScheduledTransactionsTool,
  createScheduledTransactionTool,
  checkDueScheduledTransactionsTool,
  approveScheduledInstanceTool,
  skipScheduledInstanceTool,
  listBudgetsTool,
  createBudgetTool,
  getBudgetTool,
  setBudgetAmountTool,
  listPricesTool,
  createPriceTool,
  convertMoneyTool,
  linkSimplefinAccountTool,
  listSimplefinAccountsTool,
  importSimplefinTransactionsTool,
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
