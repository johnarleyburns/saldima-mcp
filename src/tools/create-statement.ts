// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError, newGuid, parseMoney } from "@saldima/gnucash";
import { z } from "zod";
import { nowIso } from "../clock.ts";
import { commodityFraction } from "../money-view.ts";
import { toStatementView } from "../statements.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  account_id: z
    .string()
    .describe(
      "The account this statement belongs to (see list_accounts or find_account).",
    ),
  period_start: z.string().describe("YYYY-MM-DD."),
  period_end: z.string().describe("YYYY-MM-DD; cannot be before period_start."),
  beginning_balance: z
    .string()
    .describe('The statement\'s beginning balance, a decimal string, e.g. "1234.56".'),
  ending_balance: z
    .string()
    .describe('The statement\'s ending balance, a decimal string, e.g. "1200.00".'),
  source: z
    .string()
    .optional()
    .describe('Free text, e.g. a filename; defaults to "mcp".'),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without saving. Default false."),
};

export const createStatementTool: ToolDefinition<typeof schema> = {
  name: "create_statement",
  description:
    "Records a bank/credit-card statement's period and beginning/ending balance against an " +
    "account (Saldima-specific -- not a real GnuCash concept), so transactions can later be " +
    "imported under it with import_transaction and reconciled against it with " +
    "complete_statement_reconciliation.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const account = document.account(args.account_id);
      if (!account) throw new GncXmlError(`unknown account_id "${args.account_id}"`);
      const fraction = commodityFraction(document, account.commodity);
      const parseBalance = (label: string, value: string) => {
        try {
          return parseMoney(value, fraction);
        } catch {
          throw new GncXmlError(
            `"${value}" is not a valid decimal amount for ${label}`,
          );
        }
      };
      const statement = document.createStatement(
        {
          accountGuid: args.account_id,
          periodStart: args.period_start,
          periodEnd: args.period_end,
          beginningBalance: parseBalance("beginning_balance", args.beginning_balance),
          endingBalance: parseBalance("ending_balance", args.ending_balance),
          source: args.source ?? "mcp",
          createdAt: nowIso(),
        },
        newGuid(),
      );
      return { ...toStatementView(document, statement) };
    }),
};
