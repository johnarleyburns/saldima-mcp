// SPDX-License-Identifier: AGPL-3.0-only

import { formatMoney, type GncXmlDocument, type XmlStatement } from "@saldima/gnucash";
import { commodityFraction } from "./money-view.ts";

export interface StatementView {
  readonly statement_id: string;
  readonly account_id: string;
  readonly period_start: string;
  readonly period_end: string;
  readonly beginning_balance: string;
  readonly ending_balance: string;
  readonly source: string;
  readonly created_at: string;
  readonly reconciled_at: string | null;
}

/**
 * Formats an `XmlStatement` (Saldima-specific; see `@saldima/gnucash`'s
 * `XmlStatement`) for a tool result, resolving its account's own commodity
 * fraction to format `beginningBalance`/`endingBalance` the same way every
 * other money field in this server is formatted.
 */
export function toStatementView(
  document: GncXmlDocument,
  statement: XmlStatement,
): StatementView {
  const account = document.account(statement.accountGuid);
  const fraction = commodityFraction(document, account?.commodity ?? null);
  return {
    statement_id: statement.guid,
    account_id: statement.accountGuid,
    period_start: statement.periodStart,
    period_end: statement.periodEnd,
    beginning_balance: formatMoney(statement.beginningBalance, fraction),
    ending_balance: formatMoney(statement.endingBalance, fraction),
    source: statement.source,
    created_at: statement.createdAt,
    reconciled_at: statement.reconciledAt,
  };
}
