// SPDX-License-Identifier: AGPL-3.0-only

import { newGuid } from "@saldima/gnucash";
import { z } from "zod";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const PERIOD_TYPES = [
  "day",
  "week",
  "month",
  "end_of_month",
  "nth_weekday",
  "last_weekday",
  "year",
] as const;

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  name: z.string().min(1).describe('A short name, e.g. "2026 household".'),
  description: z.string().optional(),
  start: z.string().describe("First period's start date, YYYY-MM-DD."),
  period_type: z
    .enum(PERIOD_TYPES)
    .describe(
      'How often a period recurs (e.g. "month" for a monthly budget). "once" is not valid for a budget.',
    ),
  multiplier: z
    .number()
    .int()
    .positive()
    .default(1)
    .describe("Every N periods, e.g. 2 for every 2 weeks."),
  weekend_adjust: z
    .enum(["none", "back", "forward"])
    .optional()
    .describe("Default none."),
  period_count: z
    .number()
    .int()
    .positive()
    .describe("Number of periods, e.g. 12 for a year of months."),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without saving. Default false."),
};

export const createBudgetTool: ToolDefinition<typeof schema> = {
  name: "create_budget",
  description:
    "Create a budget (desktop GnuCash's Budgets): a recurrence plus a number of periods. " +
    "Use set_budget_amount afterward to budget specific accounts.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const budget = document.createBudget(
        {
          name: args.name,
          ...(args.description !== undefined ? { description: args.description } : {}),
          periodCount: args.period_count,
          recurrence: {
            periodType: args.period_type,
            multiplier: args.multiplier,
            start: args.start,
            weekendAdjust: args.weekend_adjust ?? "none",
          },
        },
        newGuid(),
      );
      return { budget_id: budget.guid };
    }),
};
