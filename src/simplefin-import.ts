// SPDX-License-Identifier: AGPL-3.0-only

import type { SimplefinTransaction } from "./simplefin.ts";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Unix seconds at UTC midnight of a `YYYY-MM-DD` date; throws on a malformed date. */
export function unixSecondsAtUtcMidnight(date: string): number {
  if (!DATE_RE.test(date)) throw new RangeError(`"${date}" is not YYYY-MM-DD`);
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new RangeError(`"${date}" is not a valid date`);
  return Math.floor(ms / 1000);
}

/**
 * SimpleFIN's `end-date` query param is exclusive ("before, not on"),
 * but this server's own `end_date` tool parameter is the caller-facing
 * inclusive upper bound (so "2026-01-01 through 2026-01-31" behaves as
 * expected) -- one day is added here to convert between the two.
 */
export function inclusiveEndDateToSimplefinEndDate(date: string): number {
  return unixSecondsAtUtcMidnight(date) + 24 * 60 * 60;
}

/** A SimpleFIN `posted` Unix-seconds timestamp as a `YYYY-MM-DD` calendar day, fixed to UTC. */
export function postedDateUtc(posted: number): string {
  const d = new Date(posted * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate(),
  ).padStart(2, "0")}`;
}

/** Flips a signed decimal amount string's sign (`"-4.50"` <-> `"4.50"`), for the counter-split. */
export function negateDecimal(amount: string): string {
  const trimmed = amount.trim();
  if (trimmed.startsWith("-")) return trimmed.slice(1);
  if (trimmed.startsWith("+")) return `-${trimmed.slice(1)}`;
  return `-${trimmed}`;
}

export interface SimplefinImportPlan {
  readonly toImport: ReadonlyArray<{ readonly transaction: SimplefinTransaction }>;
  readonly skippedPending: number;
  readonly skippedDuplicate: number;
}

/**
 * Splits a SimpleFIN account's fetched transactions into what's left to
 * import versus already-handled, against the set of SimpleFIN ids
 * already posted into this book (see `GncXmlDocument.setTransactionSimplefinId`).
 * Pure/no I/O, so the posting loop (`import-simplefin-transactions.ts`)
 * stays a thin wrapper and this split is unit-testable on its own.
 */
export function planSimplefinImport(
  transactions: readonly SimplefinTransaction[],
  alreadyImportedIds: ReadonlySet<string>,
): SimplefinImportPlan {
  const toImport: Array<{ transaction: SimplefinTransaction }> = [];
  let skippedPending = 0;
  let skippedDuplicate = 0;
  for (const transaction of transactions) {
    if (transaction.pending) {
      skippedPending += 1;
      continue;
    }
    if (alreadyImportedIds.has(transaction.id)) {
      skippedDuplicate += 1;
      continue;
    }
    toImport.push({ transaction });
  }
  return { toImport, skippedPending, skippedDuplicate };
}
