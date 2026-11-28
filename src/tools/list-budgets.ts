// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
};

export const listBudgetsTool: ToolDefinition<typeof schema> = {
  name: "list_budgets",
  description:
    "List budgets (desktop GnuCash's Budgets) in a book. Use get_budget for a budget's amounts.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => ({
      budgets: document.budgets().map((budget) => ({
        budget_id: budget.guid,
        name: budget.name,
        description: budget.description,
        period_count: budget.periodCount,
        recurrence: budget.recurrence,
      })),
    })),
};
