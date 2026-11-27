// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { trialBalance } from "../reports.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  as_of: z.string().optional().describe("YYYY-MM-DD; defaults to all time."),
};

export const trialBalanceTool: ToolDefinition<typeof schema> = {
  name: "trial_balance",
  description:
    "Desktop GnuCash's Trial Balance report: every nonzero account, debit and credit columns, as of a date.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => trialBalance(document, args.as_of)),
};
