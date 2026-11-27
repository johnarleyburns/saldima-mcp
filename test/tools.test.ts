// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { readBook } from "../src/book-io.ts";
import { TOOLS } from "../src/server.ts";
import { balanceSheetTool } from "../src/tools/balance-sheet.ts";
import { createAccountTool } from "../src/tools/create-account.ts";
import { createTransactionTool } from "../src/tools/create-transaction.ts";
import { findAccountTool } from "../src/tools/find-account.ts";
import { getAccountBalanceTool } from "../src/tools/get-account-balance.ts";
import { incomeStatementTool } from "../src/tools/income-statement.ts";
import { listAccountsTool } from "../src/tools/list-accounts.ts";
import { listBooksTool } from "../src/tools/list-books.ts";
import { reconcileSplitTool } from "../src/tools/reconcile-split.ts";
import { searchTransactionsTool } from "../src/tools/search-transactions.ts";
import { trialBalanceTool } from "../src/tools/trial-balance.ts";
import { setUpTempBook } from "./helpers.ts";

// biome-ignore lint/suspicious/noExplicitAny: test helper unpacking a tool's dynamically-shaped JSON result
function json(result: any): any {
  return JSON.parse(result.content[0]?.text ?? "null");
}

afterEach(() => {
  delete process.env.SALDIMA_MCP_BOOKS;
});

describe("TOOLS", () => {
  it("has a unique name per tool", () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("create_transaction");
  });
});

describe("list_books", () => {
  it("reports each configured book's stats", async () => {
    const { bookId } = setUpTempBook();
    const result = json(await listBooksTool.handler({}));
    expect(result.books).toHaveLength(1);
    expect(result.books[0].book_id).toBe(bookId);
    expect(result.books[0].accounts).toBe(3);
    expect(result.books[0].transactions).toBe(2);
  });

  it("surfaces a per-book error without failing the whole call", async () => {
    const { configDir } = setUpTempBook();
    const configPath = `${configDir}/books.json`;
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.books.push({ id: "broken", path: `${configDir}/does-not-exist.gnucash` });
    writeFileSync(configPath, JSON.stringify(config));

    const result = json(await listBooksTool.handler({}));
    expect(result.books).toHaveLength(2);
    const broken = result.books.find(
      (b: { book_id: string }) => b.book_id === "broken",
    );
    expect(broken.error).toBeDefined();
  });

  it("returns a tool-level error when the registry itself can't be read", async () => {
    const dir = setUpTempBook().configDir;
    process.env.SALDIMA_MCP_BOOKS = `${dir}/does-not-exist.json`;
    const result = await listBooksTool.handler({});
    expect(result.isError).toBe(true);
  });
});

describe("list_accounts", () => {
  it("lists accounts with paths", async () => {
    const { bookId } = setUpTempBook();
    const result = json(await listAccountsTool.handler({ book_id: bookId }));
    expect(result.accounts.map((a: { name: string }) => a.name).sort()).toEqual([
      "Checking",
      "Groceries",
      "Salary",
    ]);
  });

  it("filters by type", async () => {
    const { bookId } = setUpTempBook();
    const result = json(
      await listAccountsTool.handler({ book_id: bookId, type: "EXPENSE" }),
    );
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0].name).toBe("Groceries");
  });

  it("returns an error result for an unknown book_id", async () => {
    setUpTempBook();
    const result = await listAccountsTool.handler({ book_id: "nope" });
    expect(result.isError).toBe(true);
  });
});

describe("find_account", () => {
  it("finds a fuzzy match", async () => {
    const { bookId } = setUpTempBook();
    const result = json(
      await findAccountTool.handler({ book_id: bookId, query: "groc" }),
    );
    expect(result.accounts).toHaveLength(1);
  });
});

describe("search_transactions", () => {
  it("filters by query text", async () => {
    const { bookId } = setUpTempBook();
    const result = json(
      await searchTransactionsTool.handler({ book_id: bookId, query: "paycheck" }),
    );
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].description).toBe("January paycheck");
  });

  it("filters by account_id and date range, newest first", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");
    const result = json(
      await searchTransactionsTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        to: "2026-01-06",
      }),
    );
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].description).toBe("January paycheck");
  });
});

describe("get_account_balance", () => {
  it("returns a formatted balance", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");
    const result = json(
      await getAccountBalanceTool.handler({
        book_id: bookId,
        account_id: checking.guid,
      }),
    );
    expect(result.balance).toBe("2420.00");
    expect(result.currency).toBe("USD");
  });

  it("errors on an unknown account_id", async () => {
    const { bookId } = setUpTempBook();
    const result = await getAccountBalanceTool.handler({
      book_id: bookId,
      account_id: "nope",
    });
    expect(result.isError).toBe(true);
  });
});

describe("trial_balance / balance_sheet / income_statement", () => {
  it("all balance", async () => {
    const { bookId } = setUpTempBook();
    expect(json(await trialBalanceTool.handler({ book_id: bookId })).balanced).toBe(
      true,
    );
    expect(json(await balanceSheetTool.handler({ book_id: bookId })).balanced).toBe(
      true,
    );
    expect(json(await incomeStatementTool.handler({ book_id: bookId })).netIncome).toBe(
      "2420.00",
    );
  });
});

describe("create_account", () => {
  it("creates a top-level account when dry_run is omitted, and it's visible afterward", async () => {
    const { bookId, path } = setUpTempBook();
    const result = json(
      await createAccountTool.handler({
        book_id: bookId,
        name: "Savings",
        type: "BANK",
      }),
    );
    expect(result.path).toBe("Savings");
    expect(result.dry_run).toBe(false);

    const { document } = readBook(path);
    expect(document.accounts().some((a) => a.name === "Savings")).toBe(true);
  });

  it("does not persist when dry_run is true", async () => {
    const { bookId, path } = setUpTempBook();
    const result = json(
      await createAccountTool.handler({
        book_id: bookId,
        name: "Savings",
        type: "BANK",
        dry_run: true,
      }),
    );
    expect(result.dry_run).toBe(true);

    const { document } = readBook(path);
    expect(document.accounts().some((a) => a.name === "Savings")).toBe(false);
  });

  it("creates a nested account under an explicit parent", async () => {
    const { bookId, path } = setUpTempBook();
    const { document: before } = readBook(path);
    const checking = before.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");

    const result = json(
      await createAccountTool.handler({
        book_id: bookId,
        name: "Sub",
        type: "BANK",
        parent_id: checking.guid,
        currency: "USD",
        code: "101",
        description: "a sub-account",
        placeholder: false,
      }),
    );
    expect(result.path).toBe("Checking:Sub");
  });
});

describe("create_transaction", () => {
  it("previews without saving when dry_run is true", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!groceries || !checking) throw new Error("fixture missing accounts");

    const result = json(
      await createTransactionTool.handler({
        book_id: bookId,
        date: "2026-03-01",
        description: "Coffee",
        splits: [
          { account_id: groceries.guid, amount: "4.50" },
          { account_id: checking.guid, amount: "-4.50" },
        ],
        dry_run: true,
      }),
    );
    expect(result.preview.balanced).toBe(true);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2);
  });

  it("posts a real transaction and persists it", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!groceries || !checking) throw new Error("fixture missing accounts");

    const result = json(
      await createTransactionTool.handler({
        book_id: bookId,
        date: "2026-03-01",
        description: "Coffee",
        num: "77",
        currency: "USD",
        splits: [
          { account_id: groceries.guid, amount: "4.50", memo: "latte" },
          { account_id: checking.guid, amount: "-4.50" },
        ],
      }),
    );
    expect(typeof result.transaction_id).toBe("string");

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(3);
    expect(after.transaction(result.transaction_id)?.num).toBe("77");
  });

  it("returns an error result for unbalanced splits, without touching the file", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!groceries || !checking) throw new Error("fixture missing accounts");

    const result = await createTransactionTool.handler({
      book_id: bookId,
      date: "2026-03-01",
      description: "Coffee",
      splits: [
        { account_id: groceries.guid, amount: "4.50" },
        { account_id: checking.guid, amount: "-4.00" },
      ],
    });
    expect(result.isError).toBe(true);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2);
  });
});

describe("reconcile_split", () => {
  it("sets a split's reconcile state to cleared", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const transaction = document
      .transactions()
      .find((t) => t.description === "January paycheck");
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!transaction || !checking) throw new Error("fixture missing data");

    const result = json(
      await reconcileSplitTool.handler({
        book_id: bookId,
        transaction_id: transaction.guid,
        account_id: checking.guid,
        state: "c",
      }),
    );
    expect(result.state).toBe("c");

    const { document: after } = readBook(path);
    const split = after
      .transaction(transaction.guid)
      ?.splits.find((s) => s.accountGuid === checking.guid);
    expect(split?.reconcileState).toBe("c");
  });

  it("requires a reconcile_date to mark a split reconciled", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const transaction = document
      .transactions()
      .find((t) => t.description === "January paycheck");
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!transaction || !checking) throw new Error("fixture missing data");

    const result = await reconcileSplitTool.handler({
      book_id: bookId,
      transaction_id: transaction.guid,
      account_id: checking.guid,
      state: "y",
    });
    expect(result.isError).toBe(true);
  });

  it("errors when the transaction doesn't have a split on that account", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const transaction = document
      .transactions()
      .find((t) => t.description === "January paycheck");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!transaction || !groceries) throw new Error("fixture missing data");

    const result = await reconcileSplitTool.handler({
      book_id: bookId,
      transaction_id: transaction.guid,
      account_id: groceries.guid,
      state: "c",
    });
    expect(result.isError).toBe(true);
  });

  it("errors on an unknown transaction_id", async () => {
    const { bookId } = setUpTempBook();
    const result = await reconcileSplitTool.handler({
      book_id: bookId,
      transaction_id: "nope",
      account_id: "also-nope",
      state: "c",
    });
    expect(result.isError).toBe(true);
  });
});
