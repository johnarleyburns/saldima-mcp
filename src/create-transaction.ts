// SPDX-License-Identifier: AGPL-3.0-only

import {
  addMoney,
  type CommodityRef,
  equalsMoney,
  formatMoney,
  type GncXmlDocument,
  GncXmlError,
  type Money,
  money,
  newGuid,
  parseMoney,
} from "@saldima/gnucash";
import { commodityFraction } from "./money-view.ts";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export interface CreateTransactionSplitInput {
  readonly accountId: string;
  /** A plain decimal string, e.g. "-42.50". Positive is a debit, negative a credit. */
  readonly amount: string;
  readonly memo?: string;
}

export interface CreateTransactionRequest {
  readonly date: string;
  readonly description: string;
  readonly currency?: string;
  readonly num?: string;
  readonly splits: readonly CreateTransactionSplitInput[];
}

export interface CreateTransactionPreview {
  readonly currency: string;
  readonly splits: ReadonlyArray<{ accountPath: string; amount: string }>;
  readonly balanced: true;
}

function resolveCurrency(
  document: GncXmlDocument,
  code: string | undefined,
): CommodityRef {
  if (code) return { space: "ISO4217", id: code };
  const existing = document
    .commodities()
    .find(
      (commodity) => commodity.space === "ISO4217" || commodity.space === "CURRENCY",
    );
  if (existing) return { space: existing.space, id: existing.id };
  return { space: "ISO4217", id: "USD" };
}

/**
 * Validates and (unless `dryRun`) posts a transaction. Throws
 * `ValidationError` for anything the caller should fix before retrying
 * (unknown account, unbalanced splits, bad date) rather than a generic
 * `GncXmlError`, so the MCP tool can surface a clear message back to the
 * assistant.
 */
export function buildTransaction(
  document: GncXmlDocument,
  request: CreateTransactionRequest,
  accountPathOf: (accountGuid: string) => string,
): {
  currency: CommodityRef;
  fraction: bigint;
  splits: Array<{ accountGuid: string; value: Money; memo: string }>;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(request.date)) {
    throw new ValidationError(`date must be YYYY-MM-DD, got "${request.date}"`);
  }
  if (request.splits.length < 2) {
    throw new ValidationError("a transaction needs at least two splits");
  }
  const currency = resolveCurrency(document, request.currency);
  const fraction = commodityFraction(document, currency);

  const splits = request.splits.map((split) => {
    const account = document.account(split.accountId);
    if (!account) {
      throw new ValidationError(
        `unknown account_id "${split.accountId}" (path: ${accountPathOf(split.accountId)})`,
      );
    }
    let value: Money;
    try {
      value = parseMoney(split.amount, fraction);
    } catch {
      throw new ValidationError(`"${split.amount}" is not a valid decimal amount`);
    }
    return { accountGuid: split.accountId, value, memo: split.memo ?? "" };
  });

  let total = money(0n);
  for (const split of splits) total = addMoney(total, split.value);
  if (!equalsMoney(total, money(0n))) {
    throw new ValidationError(
      `splits must sum to zero in ${currency.id}; they sum to ${total.num}/${total.denom}`,
    );
  }

  return { currency, fraction, splits };
}

export function previewBuiltTransaction(
  built: ReturnType<typeof buildTransaction>,
  accountPathOf: (accountGuid: string) => string,
): CreateTransactionPreview {
  return {
    currency: built.currency.id,
    splits: built.splits.map((split) => ({
      accountPath: accountPathOf(split.accountGuid),
      amount: formatMoney(split.value, built.fraction),
    })),
    balanced: true,
  };
}

export function postBuiltTransaction(
  document: GncXmlDocument,
  request: { date: string; description: string; num?: string },
  built: ReturnType<typeof buildTransaction>,
): { guid: string } {
  const timestamp = `${request.date} 10:00:00 +0000`;
  const transactionId = newGuid();
  const splitIds = built.splits.map(() => newGuid());
  try {
    const result = document.postTransaction(
      {
        currency: built.currency,
        datePosted: timestamp,
        dateEntered: timestamp,
        description: request.description,
        ...(request.num ? { num: request.num } : {}),
        splits: built.splits.map((split) => ({
          accountGuid: split.accountGuid,
          value: split.value,
          memo: split.memo,
        })),
      },
      { transaction: transactionId, splits: splitIds },
    );
    return { guid: result.guid };
  } catch (error) {
    if (error instanceof GncXmlError) throw new ValidationError(error.message);
    throw error;
  }
}
