// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError } from "@saldima/gnucash";
import { z } from "zod";
import { toStatementView } from "../statements.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  statement_id: z.string().describe("The statement's guid (see list_statements)."),
};

export const getStatementTool: ToolDefinition<typeof schema> = {
  name: "get_statement",
  description: "One recorded statement by id (Saldima-specific; see create_statement).",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => {
      const statement = document.statement(args.statement_id);
      if (!statement) {
        throw new GncXmlError(`unknown statement_id "${args.statement_id}"`);
      }
      return toStatementView(document, statement);
    }),
};
