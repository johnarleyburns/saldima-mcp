// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  scheduled_transaction_id: z
    .string()
    .describe("From check_due_scheduled_transactions."),
  date: z
    .string()
    .describe(
      "The due instance's date, YYYY-MM-DD (from check_due_scheduled_transactions).",
    ),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without advancing. Default false."),
};

export const skipScheduledInstanceTool: ToolDefinition<typeof schema> = {
  name: "skip_scheduled_instance",
  description:
    "Skips a due scheduled-transaction instance without posting it. This permanently advances past that " +
    'instance -- it is never resurfaced later (desktop GnuCash\'s "postpone" is not supported).',
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      document.skipScheduledInstance(args.scheduled_transaction_id, args.date);
      return {
        scheduled_transaction_id: args.scheduled_transaction_id,
        date: args.date,
      };
    }),
};
