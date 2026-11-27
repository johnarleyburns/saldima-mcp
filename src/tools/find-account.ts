// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { findAccountViews } from "../accounts.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  query: z
    .string()
    .describe(
      'A substring to match against account name, path or code, e.g. "checking".',
    ),
};

export const findAccountTool: ToolDefinition<typeof schema> = {
  name: "find_account",
  description:
    'Find accounts whose name, path or code contains a substring. Use this to resolve a vague account reference ("checking", "groceries") before creating or reconciling a transaction -- if more than one account matches, ask the user which one before acting.',
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => ({
      accounts: findAccountViews(document, args.query),
    })),
};
