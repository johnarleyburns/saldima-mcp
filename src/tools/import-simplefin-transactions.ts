// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlError } from "@saldima/gnucash";
import { z } from "zod";
import { accountPathOrGuid } from "../accounts.ts";
import { findBookConfig, loadBookConfig } from "../config.ts";
import { buildTransaction, postBuiltTransaction } from "../create-transaction.ts";
import { fetchSimplefinAccounts, SimplefinError } from "../simplefin.ts";
import {
  inclusiveEndDateToSimplefinEndDate,
  negateDecimal,
  planSimplefinImport,
  postedDateUtc,
  unixSecondsAtUtcMidnight,
} from "../simplefin-import.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { errorResult, withBookWrite } from "../with-book.ts";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const schema = {
  book_id: z.string().describe("Which configured book to write (see list_books)."),
  simplefin_account_id: z
    .string()
    .describe("The SimpleFIN account id to import from (see list_simplefin_accounts)."),
  account_id: z
    .string()
    .describe(
      "The GnuCash account this SimpleFIN account maps to (e.g. your Checking account) -- " +
        "one side of every posted split, signed the same way SimpleFIN reports it (positive " +
        "increases this account's balance).",
    ),
  counter_account_id: z
    .string()
    .describe(
      "The GnuCash account for the other side of every posted split (e.g. an Uncategorized " +
        "or Imbalance placeholder) -- this tool never guesses a category per transaction; " +
        "recategorize afterward with create_transaction-style tools as needed.",
    ),
  start_date: z.string().describe("YYYY-MM-DD, inclusive."),
  end_date: z.string().describe("YYYY-MM-DD, inclusive."),
  dry_run: z
    .boolean()
    .optional()
    .describe(
      "If true, fetches from SimpleFIN and reports what would be imported/skipped, without " +
        "posting anything or recording any transaction as imported. Default false.",
    ),
};

export const importSimplefinTransactionsTool: ToolDefinition<typeof schema> = {
  name: "import_simplefin_transactions",
  description:
    "Fetches one linked SimpleFIN account's transactions in a date range and posts each " +
    "non-pending, not-already-imported one as a two-split transaction (like " +
    "create_transaction), tagging it with the SimpleFIN transaction id so a later sync " +
    "never re-imports it. Pending transactions are skipped (they aren't final yet; re-run " +
    "once SimpleFIN reports them posted).",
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
      if (!DATE_RE.test(args.start_date) || !DATE_RE.test(args.end_date)) {
        throw new SimplefinError("start_date and end_date must be YYYY-MM-DD");
      }

      const response = await fetchSimplefinAccounts(entry.simplefinAccessUrl, {
        accountIds: [args.simplefin_account_id],
        startDate: unixSecondsAtUtcMidnight(args.start_date),
        endDate: inclusiveEndDateToSimplefinEndDate(args.end_date),
      });
      const account = response.accounts.find((a) => a.id === args.simplefin_account_id);
      if (!account) {
        throw new SimplefinError(
          `SimpleFIN account "${args.simplefin_account_id}" was not found under this book's ` +
            "linked access URL (see list_simplefin_accounts)",
        );
      }

      return await withBookWrite(args.book_id, args.dry_run ?? false, (document) => {
        if (!document.account(args.account_id)) {
          throw new GncXmlError(`unknown account_id "${args.account_id}"`);
        }
        if (!document.account(args.counter_account_id)) {
          throw new GncXmlError(
            `unknown counter_account_id "${args.counter_account_id}"`,
          );
        }

        const alreadyImportedIds = new Set(
          document
            .transactions()
            .map((transaction) => transaction.simplefinId)
            .filter((id): id is string => id !== null),
        );
        const plan = planSimplefinImport(account.transactions, alreadyImportedIds);
        const accountPathOf = (guid: string) => accountPathOrGuid(document, guid);

        let imported = 0;
        const skippedInvalidAmount: string[] = [];
        for (const { transaction } of plan.toImport) {
          const date = postedDateUtc(transaction.posted);
          const description = transaction.description || "SimpleFIN import";
          let built: ReturnType<typeof buildTransaction>;
          try {
            built = buildTransaction(
              document,
              {
                date,
                description,
                splits: [
                  { accountId: args.account_id, amount: transaction.amount },
                  {
                    accountId: args.counter_account_id,
                    amount: negateDecimal(transaction.amount),
                  },
                ],
              },
              accountPathOf,
            );
          } catch {
            skippedInvalidAmount.push(transaction.id);
            continue;
          }
          if (!args.dry_run) {
            const posted = postBuiltTransaction(document, { date, description }, built);
            document.setTransactionSimplefinId(posted.guid, transaction.id);
          }
          imported += 1;
        }

        return {
          simplefin_account_id: args.simplefin_account_id,
          fetched: account.transactions.length,
          imported,
          skipped_pending: plan.skippedPending,
          skipped_duplicate: plan.skippedDuplicate,
          skipped_invalid_amount: skippedInvalidAmount,
          simplefin_errors: response.errors,
        };
      });
    } catch (error) {
      return errorResult(error);
    }
  },
};
