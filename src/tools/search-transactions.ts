// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { accountPath } from "../accounts.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { searchTransactions } from "../transactions.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  query: z
    .string()
    .optional()
    .describe("Substring to match against description, memo or check number."),
  account_id: z
    .string()
    .optional()
    .describe("Only transactions touching this account guid."),
  from: z.string().optional().describe("Inclusive lower bound, YYYY-MM-DD."),
  to: z.string().optional().describe("Inclusive upper bound, YYYY-MM-DD."),
  limit: z
    .number()
    .int()
    .positive()
    .max(500)
    .optional()
    .describe("Default 50, newest first."),
};

export const searchTransactionsTool: ToolDefinition<typeof schema> = {
  name: "search_transactions",
  description:
    "Search a book's posted transactions by description/memo text, account, and/or date range. Returns each transaction's splits with account paths and signed amounts.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => ({
      transactions: searchTransactions(
        document,
        (accountGuid) => {
          const account = document.account(accountGuid);
          return account ? accountPath(document, account) : accountGuid;
        },
        {
          ...(args.query !== undefined ? { query: args.query } : {}),
          ...(args.account_id !== undefined ? { accountGuid: args.account_id } : {}),
          ...(args.from !== undefined ? { from: args.from } : {}),
          ...(args.to !== undefined ? { to: args.to } : {}),
          limit: args.limit ?? 50,
        },
      ),
    })),
};
