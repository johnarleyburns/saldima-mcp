// SPDX-License-Identifier: AGPL-3.0-only

import { type GncXmlDocument, GncXmlError } from "@saldima/gnucash";
import { buildTransaction, postBuiltTransaction } from "./create-transaction.ts";
import { isLikelyDuplicate } from "./import-duplicates.ts";
import type { ParsedImportRow } from "./import-parse.ts";

export interface ImportFileRequest {
  /** The account this statement belongs to -- the account being imported into. */
  readonly accountId: string;
  /**
   * The other side of every imported row. OFX/QIF files are single-account
   * statements -- they only ever describe one side of each transaction --
   * and this server does no automatic category-to-account mapping in v1
   * (see README), so every row's counter-split goes here unconditionally.
   */
  readonly defaultAccountId: string;
  readonly currency?: string;
  /**
   * Post rows flagged as likely duplicates of an existing transaction on
   * `accountId` too. Default (and the caller should pass `false` or omit
   * this) is to report them but not post them.
   */
  readonly includeDuplicates: boolean;
  readonly rows: readonly ParsedImportRow[];
}

export interface ImportedTransactionView {
  readonly date: string;
  readonly description: string;
  readonly amount: string;
  readonly reference: string;
  readonly possible_duplicate: boolean;
  readonly included: boolean;
  readonly transaction_id?: string;
}

export interface ImportFileResult {
  readonly rows_parsed: number;
  readonly imported: number;
  readonly skipped_duplicates: number;
  readonly date_range: { readonly from: string | null; readonly to: string | null };
  readonly parse_warnings: readonly string[];
  readonly transactions: readonly ImportedTransactionView[];
}

function negateDecimal(amount: string): string {
  return amount.startsWith("-") ? amount.slice(1) : `-${amount}`;
}

/** `payee — memo`, falling back to a generic label, capped the same way the iOS importer caps it. */
function describeRow(row: ParsedImportRow): string {
  const parts = [row.payee, row.memo]
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const joined = parts.length > 0 ? parts.join(" — ") : "Imported transaction";
  return joined.slice(0, 200);
}

/**
 * Builds and (unless `dryRun`) posts one balanced two-split transaction per
 * parsed row, reusing `buildTransaction`/`postBuiltTransaction` (the same
 * validation/posting `create_transaction` and `import_transaction` use) so
 * posting logic is never duplicated. Rows flagged as likely duplicates of
 * an existing transaction already on `accountId` are reported but, unless
 * `request.includeDuplicates`, not posted.
 */
export function importParsedRows(
  document: GncXmlDocument,
  parseWarnings: readonly string[],
  request: ImportFileRequest,
  accountPathOf: (accountGuid: string) => string,
  dryRun: boolean,
): ImportFileResult {
  if (!document.account(request.accountId)) {
    throw new GncXmlError(
      `unknown account_id "${request.accountId}" (the account to import into)`,
    );
  }
  if (!document.account(request.defaultAccountId)) {
    throw new GncXmlError(
      `unknown default_account_id "${request.defaultAccountId}" (the account for the other ` +
        `side of each imported row)`,
    );
  }

  const existingEntries = document.transactions().flatMap((transaction) =>
    transaction.splits
      .filter((split) => split.accountGuid === request.accountId)
      .map((split) => ({
        date: transaction.datePosted.slice(0, 10),
        amount: split.value,
      })),
  );

  const transactions: ImportedTransactionView[] = [];
  let imported = 0;
  let skippedDuplicates = 0;
  let from: string | null = null;
  let to: string | null = null;

  for (const row of request.rows) {
    if (from === null || row.date < from) from = row.date;
    if (to === null || row.date > to) to = row.date;

    const description = describeRow(row);
    const built = buildTransaction(
      document,
      {
        date: row.date,
        description,
        ...(request.currency !== undefined ? { currency: request.currency } : {}),
        splits: [
          { accountId: request.accountId, amount: row.amount },
          { accountId: request.defaultAccountId, amount: negateDecimal(row.amount) },
        ],
      },
      accountPathOf,
    );

    const targetSplit = built.splits.find(
      (split) => split.accountGuid === request.accountId,
    );
    const duplicate =
      targetSplit !== undefined &&
      isLikelyDuplicate(row.date, targetSplit.value, existingEntries);
    const included = !duplicate || request.includeDuplicates;

    if (!included) {
      skippedDuplicates += 1;
      transactions.push({
        date: row.date,
        description,
        amount: row.amount,
        reference: row.reference,
        possible_duplicate: true,
        included: false,
      });
      continue;
    }

    if (dryRun) {
      imported += 1;
      transactions.push({
        date: row.date,
        description,
        amount: row.amount,
        reference: row.reference,
        possible_duplicate: duplicate,
        included: true,
      });
      continue;
    }

    const posted = postBuiltTransaction(
      document,
      {
        date: row.date,
        description,
        ...(row.reference !== "" ? { num: row.reference } : {}),
      },
      built,
    );
    imported += 1;
    transactions.push({
      date: row.date,
      description,
      amount: row.amount,
      reference: row.reference,
      possible_duplicate: duplicate,
      included: true,
      transaction_id: posted.guid,
    });
  }

  return {
    rows_parsed: request.rows.length,
    imported,
    skipped_duplicates: skippedDuplicates,
    date_range: { from, to },
    parse_warnings: parseWarnings,
    transactions,
  };
}
