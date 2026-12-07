// SPDX-License-Identifier: AGPL-3.0-only

import {
  flattenTemplate,
  GncXmlDocument,
  isTemplateId,
  newGuid,
  TEMPLATE_IDS,
  type TemplateId,
  templateById,
  writeGnuCashXml,
} from "@saldima/gnucash";
import type { BookConfigEntry } from "./config.ts";

export class CreateBookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CreateBookError";
  }
}

const DEFAULT_CURRENCY = "USD";

/** Matches the hosted web app's own fallback (`templateById(undefined)` there resolves to `personal` too). */
const DEFAULT_TEMPLATE: TemplateId = "personal";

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

/**
 * Validates an optional `template` argument against `@saldima/gnucash`'s
 * shared template registry, defaulting to `"personal"` -- the same
 * fallback `templateById(undefined)` resolves to on the hosted web app, so
 * a book created here with no `template` given gets the same starter chart
 * of accounts a new web signup would.
 */
export function normaliseNewBookTemplate(template: string | undefined): TemplateId {
  if (template === undefined) return DEFAULT_TEMPLATE;
  if (!isTemplateId(template)) {
    throw new CreateBookError(
      `template must be one of: ${TEMPLATE_IDS.join(", ")}, got "${template}"`,
    );
  }
  return template;
}

export interface NewBookPlan {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly currency: string;
  readonly template: TemplateId;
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
  input: {
    readonly name: string;
    readonly currency?: string | undefined;
    readonly template?: string | undefined;
  },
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
  const template = normaliseNewBookTemplate(input.template);
  return { id, label, path: bookFilePath(id), currency, template };
}

/**
 * A fresh, valid GnuCash book seeded with one of `@saldima/gnucash`'s
 * shared starter-chart-of-accounts templates: one currency commodity, the
 * structural root account, the template's account hierarchy, no
 * transactions. Bootstraps the same way the hosted web app's
 * `BookXmlStore.replace`/`Book.seedAccounts` do -- an empty
 * `writeGnuCashXml`/`GncXmlDocument.parse` round trip for the root and
 * currency commodity, then one `document.createAccount` call per
 * `flattenTemplate` row, tracking each row's guid by its template path so
 * a child resolves its real parent guid rather than re-walking the tree.
 * There is deliberately no "truly empty" option any more: no caller in
 * this repo needs zero accounts, and the engine's own `personal` template
 * -- this function's default via `normaliseNewBookTemplate` -- is already
 * the everyday-household starter set, not an empty placeholder.
 */
export function buildBookFromTemplate(
  currency: string,
  templateId: TemplateId,
): GncXmlDocument {
  const document = GncXmlDocument.parse(
    writeGnuCashXml({
      bookGuid: newGuid(),
      currencyCode: currency,
      fraction: 100,
      accounts: [],
      transactions: [],
    }),
  );
  const root = document.accounts().find((account) => account.type === "ROOT");
  if (!root) throw new CreateBookError("bootstrap book has no root account");

  const commodity = { space: "CURRENCY", id: currency };
  const guidByPath = new Map<string, string>();
  for (const row of flattenTemplate(templateById(templateId))) {
    const parentGuid = row.parentPath
      ? (guidByPath.get(row.parentPath) ?? root.guid)
      : root.guid;
    const account = document.createAccount(
      {
        name: row.name,
        type: row.type,
        parentGuid,
        commodity,
        code: row.code ?? "",
        hidden: row.hidden,
        placeholder: row.placeholder,
      },
      newGuid(),
    );
    guidByPath.set(row.path, account.guid);
  }
  return document;
}
