// SPDX-License-Identifier: AGPL-3.0-only

import { formatMoney, GncXmlError } from "@saldima/gnucash";
import { z } from "zod";
import { commodityFraction } from "../money-view.ts";
import { accountBalance } from "../reports.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  account_id: z
    .string()
    .describe("The account's guid (see list_accounts or find_account)."),
  as_of: z
    .string()
    .optional()
    .describe("Cumulative balance as of this date (YYYY-MM-DD); defaults to all time."),
};

export const getAccountBalanceTool: ToolDefinition<typeof schema> = {
  name: "get_account_balance",
  description:
    "Cumulative balance of one account since the book's inception, optionally as of a given date.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => {
      const account = document.account(args.account_id);
      if (!account) throw new GncXmlError(`unknown account_id "${args.account_id}"`);
      const balance = accountBalance(document, args.account_id, args.as_of);
      return {
        account_id: args.account_id,
        currency: account.commodity?.id ?? null,
        balance: formatMoney(balance, commodityFraction(document, account.commodity)),
      };
    }),
};
