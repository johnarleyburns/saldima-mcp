// SPDX-License-Identifier: AGPL-3.0-only

import {
  addMoney,
  equalsMoney,
  GncXmlError,
  type Money,
  money,
  newGuid,
  parseMoney,
} from "@saldima/gnucash";
import { z } from "zod";
import { accountPathOrGuid } from "../accounts.ts";
import { commodityFraction } from "../money-view.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { withBookWrite } from "../with-book.ts";

const PERIOD_TYPES = [
  "once",
  "day",
  "week",
  "month",
  "end_of_month",
  "nth_weekday",
  "last_weekday",
  "year",
] as const;

const splitSchema = z.object({
  account_id: z
    .string()
    .describe("The account's guid (see list_accounts or find_account)."),
  amount: z
    .string()
    .describe(
      'Signed decimal amount in the schedule\'s currency, e.g. "-42.50" or "42.50".',
    ),
});

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  name: z.string().min(1).describe('A short name for the schedule, e.g. "Rent".'),
  description: z
    .string()
    .min(1)
    .describe("Description each posted transaction will carry."),
  currency: z
    .string()
    .optional()
    .describe("ISO 4217 code; defaults to the book's own currency."),
  start: z.string().describe("First due date, YYYY-MM-DD."),
  period_type: z
    .enum(PERIOD_TYPES)
    .describe(
      '"once" fires only on start. Others repeat every multiplier periods: day/week/month/year, ' +
        '"end_of_month" (always the last day), "nth_weekday"/"last_weekday" (same weekday-of-month as start).',
    ),
  multiplier: z
    .number()
    .int()
    .positive()
    .default(1)
    .describe("Every N periods, e.g. 2 for every 2 weeks."),
  weekend_adjust: z
    .enum(["none", "back", "forward"])
    .optional()
    .describe(
      "Move a weekend due date to Friday (back) or Monday (forward). Default none.",
    ),
  end_occurrences: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Stop after this many occurrences."),
  end_date: z
    .string()
    .optional()
    .describe(
      "Stop after this date, YYYY-MM-DD. At most one of end_occurrences/end_date.",
    ),
  auto_create: z
    .boolean()
    .optional()
    .describe("Post each due instance automatically with no review. Default false."),
  auto_create_notify: z
    .boolean()
    .optional()
    .describe("Only with auto_create: still flag the posted instance for review."),
  advance_create_days: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Create this many days before due. Default 0."),
  advance_remind_days: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Show as a reminder this many days before that. Default 0."),
  splits: z
    .array(splitSchema)
    .min(2)
    .describe("The template's splits; must sum to zero in the schedule's currency."),
  dry_run: z
    .boolean()
    .optional()
    .describe("If true, validate without saving. Default false."),
};

export const createScheduledTransactionTool: ToolDefinition<typeof schema> = {
  name: "create_scheduled_transaction",
  description:
    "Create a recurring/scheduled transaction (desktop GnuCash's Scheduled Transactions) that posts automatically or on approval when due.",
  inputSchema: schema,
  handler: async (args) =>
    withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(args.start)) {
        throw new GncXmlError(`start must be YYYY-MM-DD, got "${args.start}"`);
      }
      if (args.end_occurrences !== undefined && args.end_date !== undefined) {
        throw new GncXmlError("end_occurrences and end_date are mutually exclusive");
      }
      const currencyRef = args.currency
        ? { space: "ISO4217", id: args.currency }
        : (document
            .commodities()
            .find((c) => c.space === "ISO4217" || c.space === "CURRENCY") ?? {
            space: "ISO4217",
            id: "USD",
          });
      const fraction = commodityFraction(document, currencyRef);
      const templateSplits = args.splits.map((split) => {
        const account = document.account(split.account_id);
        if (!account) {
          throw new GncXmlError(
            `unknown account_id "${split.account_id}" (path: ${accountPathOrGuid(document, split.account_id)})`,
          );
        }
        let value: Money;
        try {
          value = parseMoney(split.amount, fraction);
        } catch {
          throw new GncXmlError(`"${split.amount}" is not a valid decimal amount`);
        }
        return { accountGuid: split.account_id, value };
      });
      let total = money(0n);
      for (const split of templateSplits) total = addMoney(total, split.value);
      if (!equalsMoney(total, money(0n))) {
        throw new GncXmlError(
          `template splits must sum to zero; they sum to ${total.num}/${total.denom}`,
        );
      }

      const sx = document.createScheduledTransaction(
        {
          name: args.name,
          description: args.description,
          currency: currencyRef,
          enabled: true,
          ...(args.auto_create !== undefined ? { autoCreate: args.auto_create } : {}),
          ...(args.auto_create_notify !== undefined
            ? { autoCreateNotify: args.auto_create_notify }
            : {}),
          ...(args.advance_create_days !== undefined
            ? { advanceCreateDays: args.advance_create_days }
            : {}),
          ...(args.advance_remind_days !== undefined
            ? { advanceRemindDays: args.advance_remind_days }
            : {}),
          start: args.start,
          recurrence: {
            periodType: args.period_type,
            multiplier: args.multiplier,
            start: args.start,
            weekendAdjust: args.weekend_adjust ?? "none",
          },
          templateSplits,
          ...(args.end_occurrences !== undefined
            ? { end: { occurrences: args.end_occurrences } }
            : {}),
          ...(args.end_date !== undefined ? { end: { date: args.end_date } } : {}),
        },
        {
          scheduledTransaction: newGuid(),
          templateAccount: newGuid(),
          templateTransaction: newGuid(),
          templateSplits: templateSplits.map(() => newGuid()),
          // Ignored by the engine if a Template Root already exists for this book.
          templateRoot: newGuid(),
        },
      );
      return { scheduled_transaction_id: sx.guid };
    }),
};
