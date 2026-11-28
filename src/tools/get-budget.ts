// SPDX-License-Identifier: AGPL-3.0-only

import { formatMoney, GncXmlError } from "@saldima/gnucash";
import { z } from "zod";
import { accountPathOrGuid, listAccountViews } from "../accounts.ts";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  budget_id: z.string().describe("From list_budgets."),
  account_id: z
    .string()
    .optional()
    .describe(
      "Only this account's periods. If omitted, every account with at least one budgeted period.",
    ),
};

export const getBudgetTool: ToolDefinition<typeof schema> = {
  name: "get_budget",
  description:
    "A budget's periods and, per account, the budgeted amount and the live-computed actual for each " +
    "period (never stored -- summed from posted transactions each time).",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => {
      const budget = document.budget(args.budget_id);
      if (!budget) throw new GncXmlError(`unknown budget_id "${args.budget_id}"`);
      const defaultCurrency =
        document
          .commodities()
          .find((c) => c.space === "ISO4217" || c.space === "CURRENCY") ?? null;
      const fraction = commodityFraction(document, defaultCurrency);
      const periods = Array.from({ length: budget.periodCount }, (_, index) => {
        const range = document.periodRange(budget, index);
        return { period_index: index, start: range.start, end: range.end };
      });
      const candidateAccountIds = args.account_id
        ? [args.account_id]
        : listAccountViews(document).map((account) => account.guid);
      const accounts = candidateAccountIds
        .map((accountGuid) => {
          const amounts = periods.map((period) => {
            const budgeted = document.budgetAmount(
              budget.guid,
              accountGuid,
              period.period_index,
            );
            const actual = document.budgetActual(
              budget.guid,
              accountGuid,
              period.period_index,
            );
            return {
              period_index: period.period_index,
              budgeted: budgeted ? formatMoney(budgeted, fraction) : null,
              actual: formatMoney(actual, fraction),
            };
          });
          return {
            account_id: accountGuid,
            account_path: accountPathOrGuid(document, accountGuid),
            amounts,
          };
        })
        .filter(
          (account) =>
            args.account_id || account.amounts.some((a) => a.budgeted !== null),
        );
      return {
        budget: {
          budget_id: budget.guid,
          name: budget.name,
          description: budget.description,
          period_count: budget.periodCount,
          recurrence: budget.recurrence,
        },
        periods,
        accounts,
      };
    }),
};
