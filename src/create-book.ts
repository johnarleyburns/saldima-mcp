// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlDocument, newGuid, writeGnuCashXml } from "@saldima/gnucash";
import type { BookConfigEntry } from "./config.ts";

export class CreateBookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CreateBookError";
  }
}

const DEFAULT_CURRENCY = "USD";

/**
 * A filesystem/registry-safe id derived from a book's display name:
 * lowercase, every run of non-`[a-z0-9]` characters collapsed to one `-`,
 * no leading/trailing `-`. E.g. "ArleyXu Financial Services LLC" becomes
 * "arleyxu-financial-services-llc".
 */
export function slugifyBookName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) {
    throw new CreateBookError(`"${name}" has no characters usable in a book id`);
  }
  return slug;
}

/** Validates an optional `currency` argument, defaulting to USD like this server's other write tools. */
export function normaliseNewBookCurrency(currency: string | undefined): string {
  const value = (currency ?? DEFAULT_CURRENCY).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(value)) {
    throw new CreateBookError(
      `currency must be a 3-letter ISO 4217 code, got "${currency}"`,
    );
  }
  return value;
}

export interface NewBookPlan {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly currency: string;
}

/**
 * Resolves the id/label/path/currency a new book would be created with, and
 * checks the id doesn't collide with an already-registered one -- pure and
 * filesystem-free, so `create_book`'s real path and its `dry_run` preview
 * share exactly one source of truth for "what would this create" and can
 * never drift apart. `bookFilePath` is injected by the caller (see
 * `tools/create-book.ts`), which alone knows the registry's own directory.
 */
export function planNewBook(
  input: { readonly name: string; readonly currency?: string | undefined },
  existingEntries: readonly BookConfigEntry[],
  bookFilePath: (id: string) => string,
): NewBookPlan {
  const label = input.name.trim();
  if (!label) throw new CreateBookError("name must not be empty");
  const id = slugifyBookName(label);
  if (existingEntries.some((entry) => entry.id === id)) {
    throw new CreateBookError(
      `a book with id "${id}" (derived from "${label}") already exists -- choose a ` +
        "different name, or use that book_id directly",
    );
  }
  const currency = normaliseNewBookCurrency(input.currency);
  return { id, label, path: bookFilePath(id), currency };
}

/**
 * A fresh, minimal, valid GnuCash book: one currency commodity and the
 * structural root account, no other accounts, no transactions. Built from
 * `@saldima/gnucash`'s own public `writeGnuCashXml`/`GncXmlDocument.parse`
 * round trip -- the same one the web app's `BookXmlStore.replace` uses to
 * bootstrap a brand-new company's book -- rather than a second,
 * hand-templated empty-book XML string living in this repo too. The
 * engine itself has no dedicated "empty book" export; an empty
 * `accounts`/`transactions` snapshot is its documented way to get one.
 */
export function buildEmptyBook(currency: string): GncXmlDocument {
  return GncXmlDocument.parse(
    writeGnuCashXml({
      bookGuid: newGuid(),
      currencyCode: currency,
      fraction: 100,
      accounts: [],
      transactions: [],
    }),
  );
}
