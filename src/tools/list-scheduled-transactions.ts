// SPDX-License-Identifier: AGPL-3.0-only

import { formatMoney } from "@saldima/gnucash";
import { z } from "zod";
import { accountPathOrGuid } from "../accounts.ts";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
};

export const listScheduledTransactionsTool: ToolDefinition<typeof schema> = {
  name: "list_scheduled_transactions",
  description:
    "List recurring/scheduled transactions (desktop GnuCash's Scheduled Transactions) and their template splits.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => ({
      scheduled_transactions: document.scheduledTransactions().map((sx) => {
        const fraction = commodityFraction(document, sx.currency);
        return {
          scheduled_transaction_id: sx.guid,
          name: sx.name,
          description: sx.description,
          currency: sx.currency.id,
          enabled: sx.enabled,
          auto_create: sx.autoCreate,
          auto_create_notify: sx.autoCreateNotify,
          start: sx.start,
          last_occurred: sx.lastOccurred,
          recurrence: sx.recurrence,
          end: sx.end,
          template_splits: sx.templateSplits.map((split) => ({
            account_id: split.accountGuid,
            account_path: accountPathOrGuid(document, split.accountGuid),
            amount: formatMoney(split.value, fraction),
          })),
        };
      }),
    })),
};
