// SPDX-License-Identifier: AGPL-3.0-only

import { formatMoney, GncXmlError, subtractMoney } from "@saldima/gnucash";
import { z } from "zod";
import { nowIso, today } from "../clock.ts";
import { commodityFraction } from "../money-view.ts";
import { accountBalance } from "../reports.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  statement_id: z.string().describe("The statement's guid (see list_statements)."),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without saving. Default false."),
};

export const completeStatementReconciliationTool: ToolDefinition<typeof schema> = {
  name: "complete_statement_reconciliation",
  description:
    "Reconciles a recorded statement (see create_statement): if the account's live balance as " +
    "of the statement's period_end matches the statement's ending_balance exactly, marks every " +
    "split of every transaction imported under it (see import_transaction) reconciled and marks " +
    "the statement itself reconciled. If the balances don't match, returns the difference and " +
    "reconciles nothing -- never a partial reconciliation.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const statement = document.statement(args.statement_id);
      if (!statement) {
        throw new GncXmlError(`unknown statement_id "${args.statement_id}"`);
      }
      const account = document.account(statement.accountGuid);
      const fraction = commodityFraction(document, account?.commodity ?? null);
      const liveBalance = accountBalance(
        document,
        statement.accountGuid,
        statement.periodEnd,
      );
      const difference = subtractMoney(liveBalance, statement.endingBalance);
      if (difference.num !== 0n) {
        return {
          reconciled: false,
          statement_id: args.statement_id,
          live_balance: formatMoney(liveBalance, fraction),
          statement_ending_balance: formatMoney(statement.endingBalance, fraction),
          difference: formatMoney(difference, fraction),
        };
      }

      const reconcileDate = today();
      const taggedTransactions = document
        .transactions()
        .filter((transaction) => transaction.statementGuid === args.statement_id);
      let splitsReconciled = 0;
      for (const transaction of taggedTransactions) {
        for (const split of transaction.splits) {
          document.setSplitReconcileState(
            transaction.guid,
            split.guid,
            "y",
            reconcileDate,
          );
          splitsReconciled += 1;
        }
      }
      document.updateStatement(args.statement_id, { reconciledAt: nowIso() });

      return {
        reconciled: true,
        statement_id: args.statement_id,
        transactions_reconciled: taggedTransactions.length,
        splits_reconciled: splitsReconciled,
      };
    }),
};
