// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { accountPath } from "../accounts.ts";
import {
  buildTransaction,
  postBuiltTransaction,
  previewBuiltTransaction,
} from "../create-transaction.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const splitSchema = z.object({
  account_id: z
    .string()
    .describe("The account's guid (see list_accounts or find_account)."),
  amount: z
    .string()
    .describe(
      'Signed decimal amount in the transaction\'s currency, e.g. "-42.50" or "42.50".',
    ),
  memo: z.string().optional(),
});

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  date: z.string().describe("Posting date, YYYY-MM-DD."),
  description: z
    .string()
    .min(1)
    .describe("The transaction's payee/description line, e.g. \"Trader Joe's\"."),
  currency: z
    .string()
    .optional()
    .describe("ISO 4217 code; defaults to the book's own currency."),
  num: z.string().optional().describe("Check or reference number."),
  splits: z
    .array(splitSchema)
    .min(2)
    .describe(
      "At least two splits whose amounts sum to zero in the transaction's currency.",
    ),
  dry_run: z
    .boolean()
    .optional()
    .describe(
      "If true, validate the splits balance and return a preview without saving. Default false. " +
        "Use this first when unsure, then call again with dry_run omitted once confirmed.",
    ),
};

export const createTransactionTool: ToolDefinition<typeof schema> = {
  name: "create_transaction",
  description:
    "Post a new transaction (e.g. a bank statement or credit card line item) to a book. Splits must balance to zero; if you aren't sure of an account, call find_account first rather than guessing.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const accountPathOf = (accountGuid: string) => {
        const account = document.account(accountGuid);
        return account ? accountPath(document, account) : accountGuid;
      };
      const built = buildTransaction(
        document,
        {
          date: args.date,
          description: args.description,
          splits: args.splits.map((split) => ({
            accountId: split.account_id,
            amount: split.amount,
            ...(split.memo !== undefined ? { memo: split.memo } : {}),
          })),
          ...(args.currency !== undefined ? { currency: args.currency } : {}),
          ...(args.num !== undefined ? { num: args.num } : {}),
        },
        accountPathOf,
      );
      if (args.dry_run) {
        return { preview: previewBuiltTransaction(built, accountPathOf) };
      }
      const posted = postBuiltTransaction(
        document,
        {
          date: args.date,
          description: args.description,
          ...(args.num !== undefined ? { num: args.num } : {}),
        },
        built,
      );
      return { transaction_id: posted.guid };
    }),
};
