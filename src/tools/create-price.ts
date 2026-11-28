// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError, newGuid, parseMoney } from "@saldima/gnucash";
import { z } from "zod";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  commodity_space: z
    .string()
    .describe('e.g. "ISO4217" or "CURRENCY" for a currency, "NASDAQ" for a stock.'),
  commodity_id: z.string().describe('e.g. "EUR" or "AAPL".'),
  currency_space: z.string().describe("The currency the value is denominated in."),
  currency_id: z.string().describe('e.g. "USD".'),
  time: z
    .string()
    .describe(
      'When this price applies, "YYYY-MM-DD" or a full "YYYY-MM-DD HH:MM:SS +ZZZZ" timestamp.',
    ),
  type: z.string().optional().describe('Free text, e.g. "last".'),
  value: z.string().describe('How much currency per unit of commodity, e.g. "1.08".'),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without saving. Default false."),
};

export const createPriceTool: ToolDefinition<typeof schema> = {
  name: "create_price",
  description:
    "Adds a manual price (exchange rate or security price) to the price database, source always " +
    '"user:price-editor" -- there is no online quote fetching.',
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      const commodity = { space: args.commodity_space, id: args.commodity_id };
      const currency = { space: args.currency_space, id: args.currency_id };
      const fraction = commodityFraction(document, currency);
      let value: ReturnType<typeof parseMoney>;
      try {
        value = parseMoney(args.value, fraction);
      } catch {
        throw new GncXmlError(`"${args.value}" is not a valid decimal amount`);
      }
      const time = /^\d{4}-\d{2}-\d{2}$/.test(args.time)
        ? `${args.time} 00:00:00 +0000`
        : args.time;
      const price = document.createPrice(
        {
          commodity,
          currency,
          time,
          ...(args.type !== undefined ? { type: args.type } : {}),
          value,
        },
        newGuid(),
      );
      return { price_id: price.guid };
    }),
};
