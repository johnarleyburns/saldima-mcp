// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { listAccountViews } from "../accounts.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  type: z
    .string()
    .optional()
    .describe(
      "Filter to one account type, e.g. BANK, CASH, CREDIT, ASSET, LIABILITY, EQUITY, INCOME, EXPENSE.",
    ),
};

export const listAccountsTool: ToolDefinition<typeof schema> = {
  name: "list_accounts",
  description:
    'List every account in a book with its full path (e.g. "Assets:Bank:Checking"), type and currency.',
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => {
      const accounts = listAccountViews(document).filter(
        (account) => !args.type || account.type === args.type,
      );
      return { accounts };
    }),
};
