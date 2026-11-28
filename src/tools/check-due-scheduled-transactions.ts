// SPDX-License-Identifier: AGPL-3.0-only

import { newGuid } from "@saldima/gnucash";
import { z } from "zod";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  as_of: z
    .string()
    .optional()
    .describe(
      "Check for due instances as of this date, YYYY-MM-DD; defaults to today.",
    ),
  dry_run: z
    .boolean()
    .optional()
    .describe(
      "If true, report what would happen without posting anything. Default false.",
    ),
};

function today(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(
    now.getUTCDate(),
  ).padStart(2, "0")}`;
}

export const checkDueScheduledTransactionsTool: ToolDefinition<typeof schema> = {
  name: "check_due_scheduled_transactions",
  description:
    'Desktop GnuCash\'s "check on open": finds due scheduled transactions, silently posting the ones ' +
    "set to auto-create (optionally flagged for review) and returning the rest for you to act on with " +
    "approve_scheduled_instance or skip_scheduled_instance. Call this before trusting a book's balances " +
    "are current.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const asOf = args.as_of ?? today();
      const due = document.dueScheduledInstances(asOf);
      let autoPosted = 0;
      const review: typeof due = [];
      for (const instance of due) {
        if (instance.action === "autoPost" || instance.action === "autoPostNotify") {
          const sx = document.scheduledTransaction(instance.scheduledTransactionGuid);
          if (!sx) continue;
          document.postScheduledInstance(
            instance.scheduledTransactionGuid,
            instance.date,
            {
              transaction: newGuid(),
              splits: sx.templateSplits.map(() => newGuid()),
            },
          );
          autoPosted += 1;
          if (instance.action === "autoPostNotify") review.push(instance);
        } else {
          review.push(instance);
        }
      }
      return { auto_posted: autoPosted, needs_review: review };
    }),
};
