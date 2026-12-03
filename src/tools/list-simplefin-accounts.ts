// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { findBookConfig, loadBookConfig } from "../config.ts";
import { fetchSimplefinAccounts, SimplefinError } from "../simplefin.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { errorResult, textResult } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
};

export const listSimplefinAccountsTool: ToolDefinition<typeof schema> = {
  name: "list_simplefin_accounts",
  description:
    "Lists the accounts available under this book's linked SimpleFIN access URL (see " +
    "link_simplefin_account), with balances only -- no transaction data. Use the returned " +
    "simplefin_account_id with import_simplefin_transactions.",
  inputSchema: schema,
  handler: async (args) => {
    try {
      const entry = findBookConfig(loadBookConfig(), args.book_id);
      if (!entry.simplefinAccessUrl) {
        throw new SimplefinError(
          `book_id "${args.book_id}" has no linked SimpleFIN access URL -- run ` +
            "link_simplefin_account first",
        );
      }
      const response = await fetchSimplefinAccounts(entry.simplefinAccessUrl, {
        balancesOnly: true,
      });
      return textResult({
        accounts: response.accounts.map((account) => ({
          simplefin_account_id: account.id,
          name: account.name,
          currency: account.currency,
          balance: account.balance,
        })),
        simplefin_errors: response.errors,
      });
    } catch (error) {
      return errorResult(error);
    }
  },
};
