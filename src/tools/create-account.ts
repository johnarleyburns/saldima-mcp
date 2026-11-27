// SPDX-License-Identifier: AGPL-3.0-only

import { newGuid } from "@saldima/gnucash";
import { z } from "zod";
import { accountPath, rootAccountGuid } from "../accounts.ts";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const ACCOUNT_TYPES = [
  "ASSET",
  "BANK",
  "CASH",
  "RECEIVABLE",
  "LIABILITY",
  "CREDIT",
  "PAYABLE",
  "EQUITY",
  "INCOME",
  "EXPENSE",
] as const;

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  name: z.string().min(1).describe("The account's own name, not its full path."),
  type: z.enum(ACCOUNT_TYPES).describe("GnuCash account type."),
  parent_id: z
    .string()
    .optional()
    .describe(
      "Parent account's guid; omit to create a top-level account under the book root.",
    ),
  currency: z
    .string()
    .optional()
    .describe('ISO 4217 code, e.g. "USD"; defaults to the book\'s own currency.'),
  code: z.string().optional().describe("Account code / number."),
  description: z.string().optional(),
  placeholder: z
    .boolean()
    .optional()
    .describe("A placeholder account holds no transactions, only children."),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate and preview without saving. Default false."),
};

export const createAccountTool: ToolDefinition<typeof schema> = {
  name: "create_account",
  description: "Create a new account in a book's chart of accounts.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const parentGuid = args.parent_id ?? rootAccountGuid(document);
      const currency = args.currency
        ? { space: "ISO4217", id: args.currency }
        : (document
            .commodities()
            .find((c) => c.space === "ISO4217" || c.space === "CURRENCY") ?? {
            space: "ISO4217",
            id: "USD",
          });
      const fraction = commodityFraction(document, currency);
      const account = document.createAccount(
        {
          name: args.name,
          type: args.type,
          parentGuid,
          commodity: currency,
          commodityScu: Number(fraction),
          ...(args.code !== undefined ? { code: args.code } : {}),
          ...(args.description !== undefined ? { description: args.description } : {}),
          ...(args.placeholder !== undefined ? { placeholder: args.placeholder } : {}),
        },
        newGuid(),
      );
      return {
        account_id: account.guid,
        path: accountPath(document, account),
      };
    }),
};
