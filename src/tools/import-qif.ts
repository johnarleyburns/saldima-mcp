// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import { GncXmlError } from "@saldima/gnucash";
import { z } from "zod";
import { accountPathOrGuid } from "../accounts.ts";
import { importParsedRows } from "../import-file.ts";
import { parseQif } from "../import-parse.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  path: z.string().describe("Local filesystem path to the QIF file to import."),
  account_id: z
    .string()
    .describe(
      "The account this statement belongs to -- the account to import into (see " +
        "list_accounts or find_account).",
    ),
  default_account_id: z
    .string()
    .describe(
      "Where the other side of every imported row posts. A QIF file only describes one " +
        "account's side of each transaction, and this tool does no automatic category-to-" +
        "account mapping in v1 (QIF L/S/$ lines are read but ignored -- see README), so " +
        "every row's counter-split goes here unconditionally -- typically an " +
        '"Imbalance"/"Uncategorized" account the caller re-splits later.',
    ),
  currency: z
    .string()
    .optional()
    .describe("ISO 4217 code; defaults to the book's own currency."),
  include_duplicates: z
    .boolean()
    .optional()
    .describe(
      "Post rows flagged as a likely duplicate of an existing transaction already on " +
        "account_id (same amount, date within 3 days) too. Default false: likely duplicates " +
        "are reported in the result but not posted.",
    ),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, parse and validate without saving. Default false."),
};

export const importQifTool: ToolDefinition<typeof schema> = {
  name: "import_qif",
  description:
    "Parses a local QIF statement file (real parsing, done by this server -- unlike " +
    "import_transaction, which takes already-extracted lines from the MCP client) and posts " +
    "one transaction per usable record into account_id, with every record's other side going " +
    "to default_account_id (no automatic category mapping in v1). Reports any record it " +
    "couldn't parse rather than silently dropping it, and flags -- skipping by default -- " +
    "records that look like a duplicate of a transaction already on account_id.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      let text: string;
      try {
        text = readFileSync(args.path, "utf8");
      } catch (error) {
        throw new GncXmlError(
          `couldn't read "${args.path}": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const { rows, warnings } = parseQif(text);
      const accountPathOf = (accountGuid: string) =>
        accountPathOrGuid(document, accountGuid);
      const result = importParsedRows(
        document,
        warnings,
        {
          accountId: args.account_id,
          defaultAccountId: args.default_account_id,
          ...(args.currency !== undefined ? { currency: args.currency } : {}),
          includeDuplicates: args.include_duplicates ?? false,
          rows,
        },
        accountPathOf,
        args.dry_run ?? false,
      );
      return { file: args.path, account_id: args.account_id, ...result };
    }),
};
