// SPDX-License-Identifier: AGPL-3.0-only

import { formatMoney, GncXmlError, parseMoney } from "@saldima/gnucash";
import { z } from "zod";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
  amount: z
    .string()
    .describe('A decimal amount in the "from" commodity, e.g. "50.00".'),
  from_space: z.string().describe('e.g. "ISO4217" or "CURRENCY".'),
  from_id: z.string().describe('e.g. "EUR".'),
  to_space: z.string().describe('e.g. "ISO4217" or "CURRENCY".'),
  to_id: z.string().describe('e.g. "USD".'),
  as_of: z.string().describe("Use the price nearest this date, YYYY-MM-DD."),
};

export const convertMoneyTool: ToolDefinition<typeof schema> = {
  name: "convert_money",
  description:
    "Converts an amount between two commodities using the price database's nearest-in-time price " +
    "(desktop GnuCash's own lookup algorithm). Returns an error -- never a silent 1:1 guess -- when no " +
    "price exists for that pair; use create_price first.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => {
      const from = { space: args.from_space, id: args.from_id };
      const to = { space: args.to_space, id: args.to_id };
      const fromFraction = commodityFraction(document, from);
      let amount: ReturnType<typeof parseMoney>;
      try {
        amount = parseMoney(args.amount, fromFraction);
      } catch {
        throw new GncXmlError(`"${args.amount}" is not a valid decimal amount`);
      }
      const converted = document.convertMoney(amount, from, to, args.as_of);
      if (!converted) {
        throw new GncXmlError(
          `no price found for ${from.space}:${from.id} -> ${to.space}:${to.id}; use create_price first`,
        );
      }
      const toFraction = commodityFraction(document, to);
      return {
        amount: formatMoney(converted, toFraction),
        commodity: `${to.space}:${to.id}`,
      };
    }),
};
