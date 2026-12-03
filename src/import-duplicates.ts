// SPDX-License-Identifier: AGPL-3.0-only

import { equalsMoney, type Money } from "@saldima/gnucash";

/**
 * Ported from `saldima-ios`'s `ImportDuplicates.swift`: the same purchase
 * entered twice usually keeps a different guid but the same account,
 * amount and a date within a few days of each other.
 */
export interface ExistingEntry {
  readonly date: string;
  readonly amount: Money;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whole days between two `YYYY-MM-DD` dates, or `null` if either is unreadable. */
function daysBetween(a: string, b: string): number | null {
  const toUtcDay = (value: string): number | null => {
    const match = DATE_PATTERN.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    return Date.UTC(year, month - 1, day) / 86_400_000;
  };
  const dayA = toUtcDay(a);
  const dayB = toUtcDay(b);
  if (dayA === null || dayB === null) return null;
  return Math.abs(dayA - dayB);
}

/**
 * True if `existing` contains an entry with the same amount within
 * `windowDays` of `date` (default 3) -- never a guid or description match,
 * just date+amount, matching the iOS importer's own heuristic.
 */
export function isLikelyDuplicate(
  date: string,
  amount: Money,
  existing: readonly ExistingEntry[],
  windowDays = 3,
): boolean {
  return existing.some((entry) => {
    if (!equalsMoney(amount, entry.amount)) return false;
    const distance = daysBetween(date, entry.date);
    return distance !== null && distance <= windowDays;
  });
}
