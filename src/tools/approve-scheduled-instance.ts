// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError, newGuid } from "@saldima/gnucash";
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
    .describe("If true, validate without posting. Default false."),
};

export const approveScheduledInstanceTool: ToolDefinition<typeof schema> = {
  name: "approve_scheduled_instance",
  description:
    "Posts a due scheduled-transaction instance that needed manual approval (one returned by " +
    "check_due_scheduled_transactions with needsApproval), the same way desktop GnuCash's review dialog does.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const sx = document.scheduledTransaction(args.scheduled_transaction_id);
      if (!sx) {
        throw new GncXmlError(
          `unknown scheduled_transaction_id "${args.scheduled_transaction_id}"`,
        );
      }
      const posted = document.postScheduledInstance(
        args.scheduled_transaction_id,
        args.date,
        {
          transaction: newGuid(),
          splits: sx.templateSplits.map(() => newGuid()),
        },
      );
      return { transaction_id: posted.guid };
    }),
};
