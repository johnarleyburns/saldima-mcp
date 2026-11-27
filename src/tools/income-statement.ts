// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { incomeStatement } from "../reports.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  from: z
    .string()
    .optional()
    .describe("Inclusive lower bound, YYYY-MM-DD; omit for no bound."),
  to: z
    .string()
    .optional()
    .describe("Inclusive upper bound, YYYY-MM-DD; omit for no bound."),
};

export const incomeStatementTool: ToolDefinition<typeof schema> = {
  name: "income_statement",
  description:
    "Revenue and expenses over a date range (a profit & loss report; always a range, never a snapshot).",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) =>
      incomeStatement(document, {
        ...(args.from !== undefined ? { from: args.from } : {}),
        ...(args.to !== undefined ? { to: args.to } : {}),
      }),
    ),
};
