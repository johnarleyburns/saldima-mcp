// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { balanceSheet } from "../reports.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  as_of: z
    .string()
    .optional()
    .describe(
      "YYYY-MM-DD; defaults to now. A balance sheet is always a snapshot, never a range.",
    ),
};

export const balanceSheetTool: ToolDefinition<typeof schema> = {
  name: "balance_sheet",
  description: "Assets, liabilities, equity and retained earnings as of a single date.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => balanceSheet(document, args.as_of)),
};
