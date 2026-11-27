// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError } from "@saldima/gnucash";
import { z } from "zod";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  transaction_id: z
    .string()
    .describe("The transaction's guid (see search_transactions)."),
  account_id: z
    .string()
    .describe("Which of the transaction's splits to update, by its account guid."),
  state: z
    .enum(["n", "c", "y"])
    .describe('"n" not reconciled, "c" cleared, "y" reconciled.'),
  reconcile_date: z
    .string()
    .optional()
    .describe('Required when state is "y": YYYY-MM-DD.'),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without saving. Default false."),
};

export const reconcileSplitTool: ToolDefinition<typeof schema> = {
  name: "reconcile_split",
  description:
    'Set one split\'s reconcile state ("n"/"c"/"y"), the same action as checking a row off in GnuCash\'s Reconcile window.',
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const transaction = document.transaction(args.transaction_id);
      if (!transaction) {
        throw new GncXmlError(`unknown transaction_id "${args.transaction_id}"`);
      }
      const split = transaction.splits.find(
        (candidate) => candidate.accountGuid === args.account_id,
      );
      if (!split) {
        throw new GncXmlError(
          `transaction "${args.transaction_id}" has no split on account "${args.account_id}"`,
        );
      }
      document.setSplitReconcileState(
        args.transaction_id,
        split.guid,
        args.state,
        args.reconcile_date,
      );
      return {
        transaction_id: args.transaction_id,
        account_id: args.account_id,
        state: args.state,
      };
    }),
};
