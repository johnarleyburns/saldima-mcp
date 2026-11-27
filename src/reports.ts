// SPDX-License-Identifier: AGPL-3.0-only

import {
  addMoney,
  formatMoney,
  type GncXmlDocument,
  type Money,
  money,
  negateMoney,
} from "@saldima/gnucash";

export interface ReportAccount {
  readonly guid: string;
  readonly name: string;
  readonly accountType: string;
}

interface ReportSplit {
  readonly accountGuid: string;
  readonly value: Money;
  readonly date: string;
}

export interface ReportPeriod {
  /** Inclusive; omit for no lower bound. */
  readonly from?: string;
  /** Inclusive; omit for no upper bound. */
  readonly to?: string;
}

const ASSETS = new Set(["ASSET", "BANK", "CASH", "RECEIVABLE"]);
const LIABILITIES = new Set(["LIABILITY", "CREDIT", "PAYABLE"]);

/**
 * The book's default currency fraction, used only to format report totals
 * (which can mix accounts of different commodities). Defaults to 100
 * (cents) if the book declares no currency commodity, the same fallback
 * used elsewhere in `@saldima/gnucash`.
 */
export function defaultFraction(document: GncXmlDocument): bigint {
  const currency = document
    .commodities()
    .find(
      (commodity) => commodity.space === "ISO4217" || commodity.space === "CURRENCY",
    );
  return currency?.fraction ? BigInt(currency.fraction) : 100n;
}

function reportAccounts(document: GncXmlDocument): ReportAccount[] {
  return document.accounts().map((account) => ({
    guid: account.guid,
    name: account.name,
    accountType: account.type,
  }));
}

function reportSplits(document: GncXmlDocument): ReportSplit[] {
  const splits: ReportSplit[] = [];
  for (const transaction of document.transactions()) {
    for (const split of transaction.splits) {
      splits.push({
        accountGuid: split.accountGuid,
        value: split.value,
        date: transaction.datePosted,
      });
    }
  }
  return splits;
}

function inPeriod(date: string, period: ReportPeriod | undefined): boolean {
  if (!period) return true;
  const day = date.slice(0, 10);
  if (period.from && day < period.from) return false;
  if (period.to && day > period.to) return false;
  return true;
}

function balancesByAccount(
  splits: readonly ReportSplit[],
  period: ReportPeriod | undefined,
): Map<string, Money> {
  const totals = new Map<string, Money>();
  for (const split of splits) {
    if (!inPeriod(split.date, period)) continue;
    totals.set(
      split.accountGuid,
      addMoney(totals.get(split.accountGuid) ?? money(0n), split.value),
    );
  }
  return totals;
}

/** Cumulative balance since the book's inception, optionally as of a date. */
export function accountBalance(
  document: GncXmlDocument,
  accountGuid: string,
  asOf?: string,
): Money {
  const totals = balancesByAccount(
    reportSplits(document),
    asOf ? { to: asOf } : undefined,
  );
  return totals.get(accountGuid) ?? money(0n);
}

export interface TrialBalanceRow {
  readonly name: string;
  readonly type: string;
  readonly debit: string;
  readonly credit: string;
}

export interface TrialBalanceReport {
  readonly rows: readonly TrialBalanceRow[];
  readonly totalDebits: string;
  readonly totalCredits: string;
  readonly balanced: boolean;
}

/** As of a single date (defaults to "now"), same semantics as desktop GnuCash's Trial Balance. */
export function trialBalance(
  document: GncXmlDocument,
  asOf?: string,
): TrialBalanceReport {
  const fraction = defaultFraction(document);
  const totals = balancesByAccount(
    reportSplits(document),
    asOf ? { to: asOf } : undefined,
  );
  const rows: TrialBalanceRow[] = [];
  let totalDebits = money(0n);
  let totalCredits = money(0n);
  for (const account of reportAccounts(document)) {
    const balance = totals.get(account.guid) ?? money(0n);
    if (balance.num === 0n) continue;
    const debit = balance.num > 0n ? balance : money(0n);
    const credit = balance.num < 0n ? negateMoney(balance) : money(0n);
    rows.push({
      name: account.name,
      type: account.accountType,
      debit: formatMoney(debit, fraction),
      credit: formatMoney(credit, fraction),
    });
    totalDebits = addMoney(totalDebits, debit);
    totalCredits = addMoney(totalCredits, credit);
  }
  return {
    rows,
    totalDebits: formatMoney(totalDebits, fraction),
    totalCredits: formatMoney(totalCredits, fraction),
    balanced:
      totalDebits.num === totalCredits.num && totalDebits.denom === totalCredits.denom,
  };
}

export interface BalanceSheetReport {
  readonly assets: string;
  readonly liabilities: string;
  readonly equity: string;
  readonly retainedEarnings: string;
  readonly total: string;
  readonly balanced: boolean;
}

/** Always a snapshot as of one date (defaults to "now"), never a range, matching desktop GnuCash. */
export function balanceSheet(
  document: GncXmlDocument,
  asOf?: string,
): BalanceSheetReport {
  const fraction = defaultFraction(document);
  const totals = balancesByAccount(
    reportSplits(document),
    asOf ? { to: asOf } : undefined,
  );
  let assets = money(0n);
  let liabilities = money(0n);
  let equity = money(0n);
  let income = money(0n);
  let expense = money(0n);
  for (const account of reportAccounts(document)) {
    const balance = totals.get(account.guid) ?? money(0n);
    if (ASSETS.has(account.accountType)) assets = addMoney(assets, balance);
    else if (LIABILITIES.has(account.accountType))
      liabilities = addMoney(liabilities, balance);
    else if (account.accountType === "EQUITY") equity = addMoney(equity, balance);
    else if (account.accountType === "INCOME") income = addMoney(income, balance);
    else if (account.accountType === "EXPENSE") expense = addMoney(expense, balance);
  }
  const retained = negateMoney(addMoney(income, expense));
  const total = addMoney(
    addMoney(negateMoney(liabilities), negateMoney(equity)),
    retained,
  );
  return {
    assets: formatMoney(assets, fraction),
    liabilities: formatMoney(negateMoney(liabilities), fraction),
    equity: formatMoney(negateMoney(equity), fraction),
    retainedEarnings: formatMoney(retained, fraction),
    total: formatMoney(total, fraction),
    balanced: assets.num === total.num && assets.denom === total.denom,
  };
}

export interface IncomeStatementReport {
  readonly revenue: string;
  readonly expenses: string;
  readonly netIncome: string;
}

/** Revenue/expense activity during a period; always a range, never a snapshot. */
export function incomeStatement(
  document: GncXmlDocument,
  period?: ReportPeriod,
): IncomeStatementReport {
  const fraction = defaultFraction(document);
  const totals = balancesByAccount(reportSplits(document), period);
  let revenue = money(0n);
  let expenses = money(0n);
  for (const account of reportAccounts(document)) {
    const balance = totals.get(account.guid) ?? money(0n);
    if (account.accountType === "INCOME")
      revenue = addMoney(revenue, negateMoney(balance));
    else if (account.accountType === "EXPENSE") expenses = addMoney(expenses, balance);
  }
  return {
    revenue: formatMoney(revenue, fraction),
    expenses: formatMoney(expenses, fraction),
    netIncome: formatMoney(addMoney(revenue, negateMoney(expenses)), fraction),
  };
}
