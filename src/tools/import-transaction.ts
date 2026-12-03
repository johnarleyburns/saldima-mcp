// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError } from "@saldima/gnucash";
import { z } from "zod";
import { accountPathOrGuid } from "../accounts.ts";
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
  statement_id: z
    .string()
    .describe(
      "Tags the posted transaction as imported under this statement (see create_statement), " +
        "so complete_statement_reconciliation can later find it.",
    ),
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
      "If true, validate the splits balance and return a preview without saving or tagging " +
        "anything. Default false.",
    ),
};

export const importTransactionTool: ToolDefinition<typeof schema> = {
  name: "import_transaction",
  description:
    "Posts a transaction from an already-parsed statement line (the MCP client itself extracts " +
    "the date/description/amounts, e.g. via OCR on a PDF -- this tool does none of that) and tags " +
    "it as belonging to one statement (see create_statement), the same way create_transaction " +
    "posts one, so complete_statement_reconciliation can later find every transaction imported " +
    "under that statement.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const statement = document.statement(args.statement_id);
      if (!statement) {
        throw new GncXmlError(`unknown statement_id "${args.statement_id}"`);
      }
      const accountPathOf = (accountGuid: string) =>
        accountPathOrGuid(document, accountGuid);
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
        return {
          statement_id: args.statement_id,
          preview: previewBuiltTransaction(built, accountPathOf),
        };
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
      document.setTransactionStatementGuid(posted.guid, args.statement_id);
      return { transaction_id: posted.guid, statement_id: args.statement_id };
    }),
};
