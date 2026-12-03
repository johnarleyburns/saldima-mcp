// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { toStatementView } from "../statements.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  account_id: z
    .string()
    .optional()
    .describe("Only this account's statements; omit for every statement in the book."),
};

export const listStatementsTool: ToolDefinition<typeof schema> = {
  name: "list_statements",
  description:
    "List recorded statements (Saldima-specific; see create_statement), optionally filtered to one account.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => ({
      statements: document
        .statements(args.account_id)
        .map((statement) => toStatementView(document, statement)),
    })),
};
