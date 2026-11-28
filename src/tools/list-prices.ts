// SPDX-License-Identifier: AGPL-3.0-only

import { formatMoney } from "@saldima/gnucash";
import { z } from "zod";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBook } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to read (see list_books)."),
};

export const listPricesTool: ToolDefinition<typeof schema> = {
  name: "list_prices",
  description:
    "List the price database (desktop GnuCash's Price Editor): manual exchange rates and security prices.",
  inputSchema: schema,
  handler: async (args) =>
    withBook(args.book_id, (document) => ({
      prices: document.prices().map((price) => ({
        price_id: price.guid,
        commodity: `${price.commodity.space}:${price.commodity.id}`,
        currency: `${price.currency.space}:${price.currency.id}`,
        time: price.time,
        source: price.source,
        type: price.type,
        value: formatMoney(price.value, commodityFraction(document, price.currency)),
      })),
    })),
};
