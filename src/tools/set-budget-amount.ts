// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError, parseMoney } from "@saldima/gnucash";
import { z } from "zod";
import { accountPathOrGuid } from "../accounts.ts";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  budget_id: z.string().describe("From list_budgets."),
  account_id: z
    .string()
    .describe("The account's guid (see list_accounts or find_account)."),
  period_index: z
    .number()
    .int()
    .min(0)
    .describe("0-based period index (see get_budget)."),
  amount: z
    .string()
    .nullable()
    .describe(
      'A decimal amount, e.g. "500.00", or null to clear this period\'s budgeted amount.',
    ),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without saving. Default false."),
};

export const setBudgetAmountTool: ToolDefinition<typeof schema> = {
  name: "set_budget_amount",
  description:
    "Sets (or, with amount: null, clears) one account's budgeted amount for one period of a budget. " +
    "An unset period is simply absent -- never a zero -- matching desktop GnuCash.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const budget = document.budget(args.budget_id);
      if (!budget) throw new GncXmlError(`unknown budget_id "${args.budget_id}"`);
      const account = document.account(args.account_id);
      if (!account) {
        throw new GncXmlError(
          `unknown account_id "${args.account_id}" (path: ${accountPathOrGuid(document, args.account_id)})`,
        );
      }
      if (args.amount === null) {
        document.setBudgetAmount(budget.guid, args.account_id, args.period_index, null);
        return {
          budget_id: budget.guid,
          account_id: args.account_id,
          period_index: args.period_index,
          amount: null,
        };
      }
      const defaultCurrency =
        document
          .commodities()
          .find((c) => c.space === "ISO4217" || c.space === "CURRENCY") ?? null;
      const fraction = commodityFraction(document, defaultCurrency);
      let value: ReturnType<typeof parseMoney>;
      try {
        value = parseMoney(args.amount, fraction);
      } catch {
        throw new GncXmlError(`"${args.amount}" is not a valid decimal amount`);
      }
      document.setBudgetAmount(budget.guid, args.account_id, args.period_index, value);
      return {
        budget_id: budget.guid,
        account_id: args.account_id,
        period_index: args.period_index,
        amount: args.amount,
      };
    }),
};
