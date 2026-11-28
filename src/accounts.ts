// SPDX-License-Identifier: AGPL-3.0-only

import type { GncXmlDocument, XmlAccount } from "@saldima/gnucash";

export interface AccountView {
  readonly guid: string;
  readonly name: string;
  readonly path: string;
  readonly type: string;
  readonly code: string;
  readonly description: string;
  readonly placeholder: boolean;
  readonly hidden: boolean;
  readonly currency: string | null;
}

/** `"Assets:Bank:Checking"`-style full path, the way desktop GnuCash's account picker shows it. */
export function accountPath(document: GncXmlDocument, account: XmlAccount): string {
  const names: string[] = [account.name];
  let parentGuid = account.parentGuid;
  const seen = new Set<string>([account.guid]);
  while (parentGuid) {
    const parent = document.account(parentGuid);
    if (!parent || seen.has(parent.guid)) break;
    seen.add(parent.guid);
    if (parent.parentGuid !== null) names.unshift(parent.name);
    parentGuid = parent.parentGuid;
  }
  return names.join(":");
}

/** The account's full path, or its bare guid if it no longer exists (never throws). */
export function accountPathOrGuid(
  document: GncXmlDocument,
  accountGuid: string,
): string {
  const account = document.account(accountGuid);
  return account ? accountPath(document, account) : accountGuid;
}

export function toAccountView(
  document: GncXmlDocument,
  account: XmlAccount,
): AccountView {
  return {
    guid: account.guid,
    name: account.name,
    path: accountPath(document, account),
    type: account.type,
    code: account.code,
    description: account.description,
    placeholder: account.placeholder,
    hidden: account.hidden,
    currency: account.commodity?.id ?? null,
  };
}

/**
 * Excludes the book's own structural ROOT account -- desktop GnuCash's
 * Accounts window never shows it either. Scheduled-transaction template
 * accounts don't need separate filtering here: they live inside the
 * `gnc:template-transactions` wrapper, a sibling of `gnc:book`'s direct
 * `gnc:account` children that `GncXmlDocument.accounts()` scans, so they
 * never appear in this list in the first place.
 */
export function listAccountViews(document: GncXmlDocument): AccountView[] {
  return document
    .accounts()
    .filter((account) => account.type !== "ROOT")
    .map((account) => toAccountView(document, account));
}

/** The book's structural root account, used as the default parent for a new top-level account. */
export function rootAccountGuid(document: GncXmlDocument): string {
  const root = document.accounts().find((account) => account.type === "ROOT");
  if (!root) throw new Error("book has no root account");
  return root.guid;
}

/** Case-insensitive substring match over name, full path and code -- helps an assistant disambiguate a vague reference like "checking". */
export function findAccountViews(
  document: GncXmlDocument,
  query: string,
): AccountView[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return listAccountViews(document).filter(
    (account) =>
      account.name.toLowerCase().includes(needle) ||
      account.path.toLowerCase().includes(needle) ||
      account.code.toLowerCase().includes(needle),
  );
}
