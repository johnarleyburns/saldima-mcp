// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { accountPath } from "../src/accounts.ts";
import {
  buildTransaction,
  postBuiltTransaction,
  previewBuiltTransaction,
  ValidationError,
} from "../src/create-transaction.ts";
import { buildSampleBook } from "./helpers.ts";

function pathOf(document: ReturnType<typeof buildSampleBook>) {
  return (accountGuid: string) => {
    const account = document.account(accountGuid);
    return account ? accountPath(document, account) : accountGuid;
  };
}

function guidFor(document: ReturnType<typeof buildSampleBook>, name: string): string {
  const account = document.accounts().find((a) => a.name === name);
  if (!account) throw new Error(`fixture missing ${name}`);
  return account.guid;
}

describe("buildTransaction", () => {
  it("rejects a malformed date", () => {
    const document = buildSampleBook();
    expect(() =>
      buildTransaction(
        document,
        {
          date: "01/05/2026",
          description: "x",
          splits: [
            { accountId: "a", amount: "1" },
            { accountId: "b", amount: "-1" },
          ],
        },
        pathOf(document),
      ),
    ).toThrow(ValidationError);
  });

  it("rejects fewer than two splits", () => {
    const document = buildSampleBook();
    expect(() =>
      buildTransaction(
        document,
        {
          date: "2026-01-05",
          description: "x",
          splits: [{ accountId: guidFor(document, "Checking"), amount: "1" }],
        },
        pathOf(document),
      ),
    ).toThrow(/at least two splits/);
  });

  it("rejects an unknown account", () => {
    const document = buildSampleBook();
    expect(() =>
      buildTransaction(
        document,
        {
          date: "2026-01-05",
          description: "x",
          splits: [
            { accountId: "doesnotexist", amount: "1" },
            { accountId: guidFor(document, "Checking"), amount: "-1" },
          ],
        },
        pathOf(document),
      ),
    ).toThrow(/unknown account_id/);
  });

  it("rejects a malformed amount", () => {
    const document = buildSampleBook();
    expect(() =>
      buildTransaction(
        document,
        {
          date: "2026-01-05",
          description: "x",
          splits: [
            { accountId: guidFor(document, "Checking"), amount: "not-a-number" },
            { accountId: guidFor(document, "Groceries"), amount: "-1" },
          ],
        },
        pathOf(document),
      ),
    ).toThrow(/not a valid decimal amount/);
  });

  it("rejects unbalanced splits", () => {
    const document = buildSampleBook();
    expect(() =>
      buildTransaction(
        document,
        {
          date: "2026-01-05",
          description: "x",
          splits: [
            { accountId: guidFor(document, "Checking"), amount: "10.00" },
            { accountId: guidFor(document, "Groceries"), amount: "-9.00" },
          ],
        },
        pathOf(document),
      ),
    ).toThrow(/must sum to zero/);
  });

  it("builds a balanced transaction and defaults to the book's own currency", () => {
    const document = buildSampleBook();
    const built = buildTransaction(
      document,
      {
        date: "2026-02-01",
        description: "Coffee",
        splits: [
          { accountId: guidFor(document, "Groceries"), amount: "4.50", memo: "latte" },
          { accountId: guidFor(document, "Checking"), amount: "-4.50" },
        ],
      },
      pathOf(document),
    );
    expect(built.currency.id).toBe("USD");
    expect(built.splits).toHaveLength(2);
  });
});

describe("previewBuiltTransaction", () => {
  it("formats each split's account path and amount", () => {
    const document = buildSampleBook();
    const built = buildTransaction(
      document,
      {
        date: "2026-02-01",
        description: "Coffee",
        splits: [
          { accountId: guidFor(document, "Groceries"), amount: "4.50" },
          { accountId: guidFor(document, "Checking"), amount: "-4.50" },
        ],
      },
      pathOf(document),
    );
    const preview = previewBuiltTransaction(built, pathOf(document));
    expect(preview.balanced).toBe(true);
    expect(preview.splits).toEqual([
      { accountPath: "Groceries", amount: "4.50" },
      { accountPath: "Checking", amount: "-4.50" },
    ]);
  });
});

describe("postBuiltTransaction", () => {
  it("posts a real transaction that then shows up in transactions()", () => {
    const document = buildSampleBook();
    const built = buildTransaction(
      document,
      {
        date: "2026-02-01",
        description: "Coffee",
        splits: [
          { accountId: guidFor(document, "Groceries"), amount: "4.50" },
          { accountId: guidFor(document, "Checking"), amount: "-4.50" },
        ],
      },
      pathOf(document),
    );
    const posted = postBuiltTransaction(
      document,
      { date: "2026-02-01", description: "Coffee" },
      built,
    );
    expect(document.transaction(posted.guid)?.description).toBe("Coffee");
    expect(document.transactions()).toHaveLength(3);
  });

  it("carries an optional num through", () => {
    const document = buildSampleBook();
    const built = buildTransaction(
      document,
      {
        date: "2026-02-01",
        description: "Coffee",
        splits: [
          { accountId: guidFor(document, "Groceries"), amount: "4.50" },
          { accountId: guidFor(document, "Checking"), amount: "-4.50" },
        ],
      },
      pathOf(document),
    );
    const posted = postBuiltTransaction(
      document,
      { date: "2026-02-01", description: "Coffee", num: "1042" },
      built,
    );
    expect(document.transaction(posted.guid)?.num).toBe("1042");
  });
});
