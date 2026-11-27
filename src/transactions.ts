// SPDX-License-Identifier: AGPL-3.0-only

import {
  formatMoney,
  type GncXmlDocument,
  type XmlTransaction,
} from "@saldima/gnucash";
import { commodityFraction } from "./money-view.ts";

export interface SplitView {
  readonly accountGuid: string;
  readonly accountPath: string;
  readonly memo: string;
  readonly amount: string;
  readonly reconcileState: string;
}

export interface TransactionView {
  readonly guid: string;
  readonly date: string;
  readonly description: string;
  readonly num: string;
  readonly currency: string | null;
  readonly voided: boolean;
  readonly splits: readonly SplitView[];
}

export function toTransactionView(
  document: GncXmlDocument,
  transaction: XmlTransaction,
  accountPathOf: (accountGuid: string) => string,
): TransactionView {
  const fraction = commodityFraction(document, transaction.currency);
  return {
    guid: transaction.guid,
    date: transaction.datePosted.slice(0, 10),
    description: transaction.description,
    num: transaction.num,
    currency: transaction.currency?.id ?? null,
    voided: transaction.voided,
    splits: transaction.splits.map((split) => ({
      accountGuid: split.accountGuid,
      accountPath: accountPathOf(split.accountGuid),
      memo: split.memo,
      amount: formatMoney(split.value, fraction),
      reconcileState: split.reconcileState,
    })),
  };
}

export interface SearchTransactionsOptions {
  readonly query?: string;
  readonly accountGuid?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
}

export function searchTransactions(
  document: GncXmlDocument,
  accountPathOf: (accountGuid: string) => string,
  options: SearchTransactionsOptions,
): TransactionView[] {
  const needle = options.query?.trim().toLowerCase();
  const matches = document.transactions().filter((transaction) => {
    const day = transaction.datePosted.slice(0, 10);
    if (options.from && day < options.from) return false;
    if (options.to && day > options.to) return false;
    if (
      options.accountGuid &&
      !transaction.splits.some((s) => s.accountGuid === options.accountGuid)
    ) {
      return false;
    }
    if (needle) {
      const haystack = [
        transaction.description,
        transaction.num,
        ...transaction.splits.map((split) => split.memo),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
  matches.sort((a, b) => b.datePosted.localeCompare(a.datePosted));
  const limited = options.limit ? matches.slice(0, options.limit) : matches;
  return limited.map((transaction) =>
    toTransactionView(document, transaction, accountPathOf),
  );
}
