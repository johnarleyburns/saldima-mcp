// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { flattenTemplate, TEMPLATE_IDS, templateById } from "@saldima/gnucash";
import { afterEach, describe, expect, it } from "vitest";
import { readBook } from "../src/book-io.ts";
import { today } from "../src/clock.ts";
import { TOOLS } from "../src/server.ts";
import { approveScheduledInstanceTool } from "../src/tools/approve-scheduled-instance.ts";
import { balanceSheetTool } from "../src/tools/balance-sheet.ts";
import { checkDueScheduledTransactionsTool } from "../src/tools/check-due-scheduled-transactions.ts";
import { completeStatementReconciliationTool } from "../src/tools/complete-statement-reconciliation.ts";
import { convertMoneyTool } from "../src/tools/convert-money.ts";
import { createAccountTool } from "../src/tools/create-account.ts";
import { createBookTool } from "../src/tools/create-book.ts";
import { createBudgetTool } from "../src/tools/create-budget.ts";
import { createPriceTool } from "../src/tools/create-price.ts";
import { createScheduledTransactionTool } from "../src/tools/create-scheduled-transaction.ts";
import { createStatementTool } from "../src/tools/create-statement.ts";
import { createTransactionTool } from "../src/tools/create-transaction.ts";
import { findAccountTool } from "../src/tools/find-account.ts";
import { getAccountBalanceTool } from "../src/tools/get-account-balance.ts";
import { getBudgetTool } from "../src/tools/get-budget.ts";
import { getStatementTool } from "../src/tools/get-statement.ts";
import { importTransactionTool } from "../src/tools/import-transaction.ts";
import { incomeStatementTool } from "../src/tools/income-statement.ts";
import { listAccountsTool } from "../src/tools/list-accounts.ts";
import { listBooksTool } from "../src/tools/list-books.ts";
import { listBudgetsTool } from "../src/tools/list-budgets.ts";
import { listPricesTool } from "../src/tools/list-prices.ts";
import { listScheduledTransactionsTool } from "../src/tools/list-scheduled-transactions.ts";
import { listStatementsTool } from "../src/tools/list-statements.ts";
import { reconcileSplitTool } from "../src/tools/reconcile-split.ts";
import { searchTransactionsTool } from "../src/tools/search-transactions.ts";
import { setBudgetAmountTool } from "../src/tools/set-budget-amount.ts";
import { skipScheduledInstanceTool } from "../src/tools/skip-scheduled-instance.ts";
import { trialBalanceTool } from "../src/tools/trial-balance.ts";
import { setUpTempBook } from "./helpers.ts";

// biome-ignore lint/suspicious/noExplicitAny: test helper unpacking a tool's dynamically-shaped JSON result
function json(result: any): any {
  return JSON.parse(result.content[0]?.text ?? "null");
}

// biome-ignore lint/suspicious/noExplicitAny: test helper unpacking an error tool-result's plain-text content
function errorText(result: any): string {
  return result.content[0]?.text ?? "";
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

describe("create_book", () => {
  it("creates a real, re-openable book file seeded with the default (personal) template, and registers it for list_books", async () => {
    const { configDir } = setUpTempBook();
    const result = json(
      await createBookTool.handler({ name: "ArleyXu Financial Services LLC" }),
    );
    expect(result.dry_run).toBe(false);
    expect(result.book_id).toBe("arleyxu-financial-services-llc");
    expect(result.label).toBe("ArleyXu Financial Services LLC");
    expect(result.currency).toBe("USD");
    expect(result.template).toBe("personal");
    expect(result.path).toBe(`${configDir}/arleyxu-financial-services-llc.gnucash`);

    // The file on disk is a real, parseable book with the personal
    // template's starter chart of accounts -- not empty: no `template` was
    // given, so this matches the hosted web app's own default.
    const { document } = readBook(result.path);
    const expectedAccountCount = flattenTemplate(templateById("personal")).length;
    expect(document.accounts().filter((a) => a.type !== "ROOT")).toHaveLength(
      expectedAccountCount,
    );
    expect(document.accounts().some((a) => a.name === "Checking")).toBe(true);
    expect(document.transactions()).toHaveLength(0);

    // list_books now reports both the original fixture book and this one.
    const books = json(await listBooksTool.handler({})).books;
    expect(books.map((b: { book_id: string }) => b.book_id).sort()).toEqual([
      "arleyxu-financial-services-llc",
      "test-book",
    ]);
    const created = books.find(
      (b: { book_id: string }) => b.book_id === "arleyxu-financial-services-llc",
    );
    expect(created).toMatchObject({
      label: "ArleyXu Financial Services LLC",
      accounts: expectedAccountCount,
      transactions: 0,
    });
  });

  it("applies an explicitly chosen template's starter chart of accounts", async () => {
    setUpTempBook();
    const result = json(
      await createBookTool.handler({ name: "Beach House Co", template: "airbnb-host" }),
    );
    expect(result.template).toBe("airbnb-host");
    const { document } = readBook(result.path);
    const expectedRows = flattenTemplate(templateById("airbnb-host"));
    expect(document.accounts().filter((a) => a.type !== "ROOT")).toHaveLength(
      expectedRows.length,
    );
    for (const row of expectedRows) {
      expect(document.accounts().some((a) => a.name === row.name)).toBe(true);
    }
  });

  it.each(TEMPLATE_IDS)(
    "produces a valid starter book for every real template id (%s)",
    async (templateId) => {
      setUpTempBook();
      const result = json(
        await createBookTool.handler({
          name: `Template Check ${templateId}`,
          template: templateId,
        }),
      );
      expect(result.isError).toBeUndefined();
      expect(result.template).toBe(templateId);
      const { document } = readBook(result.path);
      const expectedRows = flattenTemplate(templateById(templateId));
      expect(document.accounts().filter((a) => a.type !== "ROOT")).toHaveLength(
        expectedRows.length,
      );
      expect(document.transactions()).toHaveLength(0);
    },
  );

  it("errors clearly on an unknown template instead of silently falling back", async () => {
    setUpTempBook();
    const result = await createBookTool.handler({
      name: "Bad Template Co",
      // @ts-expect-error -- deliberately invalid to exercise the zod enum rejection
      template: "not-a-real-template",
    });
    expect(result.isError).toBe(true);
  });

  it("defaults to USD and accepts an explicit currency", async () => {
    setUpTempBook();
    const eur = json(
      await createBookTool.handler({ name: "Euro Co", currency: "eur" }),
    );
    expect(eur.currency).toBe("EUR");
  });

  it("errors clearly on a slug collision instead of overwriting the existing book", async () => {
    const { configDir } = setUpTempBook();
    const first = json(await createBookTool.handler({ name: "Acme Ltd" }));
    expect(first.dry_run).toBe(false);

    const second = await createBookTool.handler({ name: "Acme Ltd" });
    expect(second.isError).toBe(true);
    expect(errorText(second)).toContain("already exists");

    // The original file is untouched and still the only one registered under that id.
    const books = json(await listBooksTool.handler({})).books;
    expect(
      books.filter((b: { book_id: string }) => b.book_id === "acme-ltd"),
    ).toHaveLength(1);
    expect(existsSync(`${configDir}/acme-ltd.gnucash`)).toBe(true);
  });

  it("errors clearly on a name with no usable id characters", async () => {
    setUpTempBook();
    const result = await createBookTool.handler({ name: "!!!" });
    expect(result.isError).toBe(true);
    expect(errorText(result)).toContain("no characters usable");
  });

  it("errors clearly on an invalid currency code", async () => {
    setUpTempBook();
    const result = await createBookTool.handler({
      name: "Bad Currency Co",
      currency: "US",
    });
    expect(result.isError).toBe(true);
    expect(errorText(result)).toContain("3-letter ISO 4217 code");
  });

  it("errors clearly on an unregistered file already sitting at the target path", async () => {
    const { configDir } = setUpTempBook();
    writeFileSync(`${configDir}/orphan-co.gnucash`, "not a real book, just in the way");
    const result = await createBookTool.handler({ name: "Orphan Co" });
    expect(result.isError).toBe(true);
    expect(errorText(result)).toContain("refusing to overwrite");
    expect(json(await listBooksTool.handler({})).books).toHaveLength(1);
  });

  it("dry_run previews the id/path/template and writes nothing", async () => {
    const { configDir } = setUpTempBook();
    const result = json(
      await createBookTool.handler({ name: "Should Not Exist", dry_run: true }),
    );
    expect(result).toEqual({
      dry_run: true,
      book_id: "should-not-exist",
      label: "Should Not Exist",
      currency: "USD",
      template: "personal",
      path: `${configDir}/should-not-exist.gnucash`,
    });
    expect(existsSync(result.path)).toBe(false);

    const books = json(await listBooksTool.handler({})).books;
    expect(books).toHaveLength(1);
    expect(books[0].book_id).toBe("test-book");
  });

  it("dry_run also previews an explicitly chosen template", async () => {
    setUpTempBook();
    const result = json(
      await createBookTool.handler({
        name: "Preview Co",
        template: "restaurant",
        dry_run: true,
      }),
    );
    expect(result.dry_run).toBe(true);
    expect(result.template).toBe("restaurant");
    expect(existsSync(result.path)).toBe(false);
  });

  it("the new book is immediately usable by another tool via its returned book_id", async () => {
    setUpTempBook();
    const created = json(await createBookTool.handler({ name: "New Co" }));

    const account = json(
      await createAccountTool.handler({
        book_id: created.book_id,
        name: "Checking",
        type: "BANK",
      }),
    );
    expect(account.dry_run).toBe(false);
    expect(account.path).toBe("Checking");

    const { document } = readBook(created.path);
    expect(document.accounts().some((a) => a.name === "Checking")).toBe(true);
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

describe("list_scheduled_transactions / create_scheduled_transaction", () => {
  it("creates a scheduled transaction and lists it back", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const created = json(
      await createScheduledTransactionTool.handler({
        book_id: bookId,
        name: "Weekly groceries",
        description: "Groceries",
        start: "2026-03-01",
        period_type: "week",
        multiplier: 1,
        auto_create: true,
        splits: [
          { account_id: groceries.guid, amount: "100.00" },
          { account_id: checking.guid, amount: "-100.00" },
        ],
      }),
    );
    expect(typeof created.scheduled_transaction_id).toBe("string");

    const listed = json(
      await listScheduledTransactionsTool.handler({ book_id: bookId }),
    );
    expect(listed.scheduled_transactions).toHaveLength(1);
    expect(listed.scheduled_transactions[0].name).toBe("Weekly groceries");
    expect(listed.scheduled_transactions[0].template_splits).toHaveLength(2);
  });

  it("rejects unbalanced template splits", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const result = await createScheduledTransactionTool.handler({
      book_id: bookId,
      name: "Bad",
      description: "Bad",
      start: "2026-03-01",
      period_type: "month",
      multiplier: 1,
      splits: [
        { account_id: groceries.guid, amount: "100.00" },
        { account_id: checking.guid, amount: "-90.00" },
      ],
    });
    expect(result.isError).toBe(true);
  });

  it("rejects a mutually-exclusive end spec", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const result = await createScheduledTransactionTool.handler({
      book_id: bookId,
      name: "Bad end",
      description: "Bad end",
      start: "2026-03-01",
      period_type: "month",
      multiplier: 1,
      end_occurrences: 3,
      end_date: "2026-12-01",
      splits: [
        { account_id: groceries.guid, amount: "100.00" },
        { account_id: checking.guid, amount: "-100.00" },
      ],
    });
    expect(result.isError).toBe(true);
  });
});

describe("check_due_scheduled_transactions / approve / skip", () => {
  function createWeeklySchedule(
    bookId: string,
    checkingGuid: string,
    groceriesGuid: string,
    autoCreate: boolean,
  ) {
    return createScheduledTransactionTool.handler({
      book_id: bookId,
      name: autoCreate ? "Auto weekly" : "Manual weekly",
      description: "Groceries",
      start: "2026-01-01",
      period_type: "week",
      multiplier: 1,
      auto_create: autoCreate,
      splits: [
        { account_id: groceriesGuid, amount: "25.00" },
        { account_id: checkingGuid, amount: "-25.00" },
      ],
    });
  }

  it("auto-posts an auto-create schedule and reports it, leaving a manual one for review", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    await createWeeklySchedule(bookId, checking.guid, groceries.guid, true);
    await createWeeklySchedule(bookId, checking.guid, groceries.guid, false);

    const result = json(
      await checkDueScheduledTransactionsTool.handler({
        book_id: bookId,
        as_of: "2026-01-01",
      }),
    );
    expect(result.auto_posted).toBe(1);
    expect(result.needs_review).toHaveLength(1);
    expect(result.needs_review[0].action).toBe("needsApproval");
  });

  it("dry_run reports without posting anything", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");
    await createWeeklySchedule(bookId, checking.guid, groceries.guid, true);

    const result = json(
      await checkDueScheduledTransactionsTool.handler({
        book_id: bookId,
        as_of: "2026-01-01",
        dry_run: true,
      }),
    );
    expect(result.auto_posted).toBe(1);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2); // only the fixture's own two
  });

  it("approves a needs-approval instance, posting a real transaction", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");
    const created = json(
      await createWeeklySchedule(bookId, checking.guid, groceries.guid, false),
    );

    const result = json(
      await approveScheduledInstanceTool.handler({
        book_id: bookId,
        scheduled_transaction_id: created.scheduled_transaction_id,
        date: "2026-01-01",
      }),
    );
    expect(typeof result.transaction_id).toBe("string");

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(3);
  });

  it("skips an instance without posting, advancing past it", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");
    const created = json(
      await createWeeklySchedule(bookId, checking.guid, groceries.guid, false),
    );

    const result = json(
      await skipScheduledInstanceTool.handler({
        book_id: bookId,
        scheduled_transaction_id: created.scheduled_transaction_id,
        date: "2026-01-01",
      }),
    );
    expect(result.scheduled_transaction_id).toBe(created.scheduled_transaction_id);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2); // nothing new posted
  });
});

describe("list_budgets / create_budget / get_budget / set_budget_amount", () => {
  it("creates a budget, sets an amount, and reads it back with the live actual", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!groceries) throw new Error("fixture missing accounts");

    const created = json(
      await createBudgetTool.handler({
        book_id: bookId,
        name: "2026 household",
        start: "2026-01-01",
        period_type: "month",
        multiplier: 1,
        period_count: 3,
      }),
    );
    expect(typeof created.budget_id).toBe("string");

    const listed = json(await listBudgetsTool.handler({ book_id: bookId }));
    expect(listed.budgets).toHaveLength(1);

    const set = json(
      await setBudgetAmountTool.handler({
        book_id: bookId,
        budget_id: created.budget_id,
        account_id: groceries.guid,
        period_index: 0,
        amount: "100.00",
      }),
    );
    expect(set.amount).toBe("100.00");

    const budget = json(
      await getBudgetTool.handler({ book_id: bookId, budget_id: created.budget_id }),
    );
    expect(budget.periods).toHaveLength(3);
    const groceriesRow = budget.accounts.find(
      (a: { account_id: string }) => a.account_id === groceries.guid,
    );
    expect(groceriesRow.amounts[0].budgeted).toBe("100.00");
    // The fixture's own grocery transaction (2026-01-10, $80.00) falls in period 0.
    expect(groceriesRow.amounts[0].actual).toBe("80.00");

    const cleared = json(
      await setBudgetAmountTool.handler({
        book_id: bookId,
        budget_id: created.budget_id,
        account_id: groceries.guid,
        period_index: 0,
        amount: null,
      }),
    );
    expect(cleared.amount).toBeNull();
  });

  it("returns an error for an unknown budget_id", async () => {
    const { bookId } = setUpTempBook();
    const result = await getBudgetTool.handler({ book_id: bookId, budget_id: "nope" });
    expect(result.isError).toBe(true);
  });
});

describe("list_prices / create_price / convert_money", () => {
  it("creates a price, lists it, and converts using it", async () => {
    const { bookId } = setUpTempBook();
    const created = json(
      await createPriceTool.handler({
        book_id: bookId,
        commodity_space: "CURRENCY",
        commodity_id: "EUR",
        currency_space: "ISO4217",
        currency_id: "USD",
        time: "2026-01-15",
        value: "1.08",
      }),
    );
    expect(typeof created.price_id).toBe("string");

    const listed = json(await listPricesTool.handler({ book_id: bookId }));
    expect(listed.prices).toHaveLength(1);
    expect(listed.prices[0].value).toBe("1.08");

    const converted = json(
      await convertMoneyTool.handler({
        book_id: bookId,
        amount: "50.00",
        from_space: "CURRENCY",
        from_id: "EUR",
        to_space: "ISO4217",
        to_id: "USD",
        as_of: "2026-01-15",
      }),
    );
    expect(converted.amount).toBe("54.00");
  });

  it("returns an error when no price exists for the pair", async () => {
    const { bookId } = setUpTempBook();
    const result = await convertMoneyTool.handler({
      book_id: bookId,
      amount: "50.00",
      from_space: "CURRENCY",
      from_id: "EUR",
      to_space: "ISO4217",
      to_id: "USD",
      as_of: "2026-01-15",
    });
    expect(result.isError).toBe(true);
  });
});

describe("create_statement / list_statements / get_statement", () => {
  it("creates a statement, persists it, and reads it back", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");

    const created = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-01-01",
        period_end: "2026-01-31",
        beginning_balance: "0.00",
        ending_balance: "2420.00",
      }),
    );
    expect(typeof created.statement_id).toBe("string");
    expect(created.dry_run).toBe(false);

    const { document: after } = readBook(path);
    expect(after.statements()).toHaveLength(1);

    const listed = json(await listStatementsTool.handler({ book_id: bookId }));
    expect(listed.statements).toHaveLength(1);
    expect(listed.statements[0].statement_id).toBe(created.statement_id);
    expect(listed.statements[0].ending_balance).toBe("2420.00");
    expect(listed.statements[0].source).toBe("mcp");

    const filtered = json(
      await listStatementsTool.handler({ book_id: bookId, account_id: checking.guid }),
    );
    expect(filtered.statements).toHaveLength(1);

    const got = json(
      await getStatementTool.handler({
        book_id: bookId,
        statement_id: created.statement_id,
      }),
    );
    expect(got.ending_balance).toBe("2420.00");
    expect(got.reconciled_at).toBeNull();
  });

  it("accepts a custom source and does not persist when dry_run is true", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");

    const result = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-01-01",
        period_end: "2026-01-31",
        beginning_balance: "0.00",
        ending_balance: "2420.00",
        source: "chase-pdf",
        dry_run: true,
      }),
    );
    expect(result.dry_run).toBe(true);

    const { document: after } = readBook(path);
    expect(after.statements()).toHaveLength(0);
  });

  it("errors on an unknown account_id", async () => {
    const { bookId } = setUpTempBook();
    const result = await createStatementTool.handler({
      book_id: bookId,
      account_id: "nope",
      period_start: "2026-01-01",
      period_end: "2026-01-31",
      beginning_balance: "0.00",
      ending_balance: "100.00",
    });
    expect(result.isError).toBe(true);
  });

  it("errors on a malformed decimal balance", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");

    const result = await createStatementTool.handler({
      book_id: bookId,
      account_id: checking.guid,
      period_start: "2026-01-01",
      period_end: "2026-01-31",
      beginning_balance: "not-a-number",
      ending_balance: "100.00",
    });
    expect(result.isError).toBe(true);
  });

  it("errors when get_statement is given an unknown statement_id", async () => {
    const { bookId } = setUpTempBook();
    const result = await getStatementTool.handler({
      book_id: bookId,
      statement_id: "nope",
    });
    expect(result.isError).toBe(true);
  });
});

describe("import_transaction", () => {
  it("posts a transaction and tags it with the statement guid", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const statement = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-02-01",
        period_end: "2026-02-28",
        beginning_balance: "2420.00",
        ending_balance: "2415.50",
      }),
    );

    const result = json(
      await importTransactionTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
        date: "2026-02-05",
        description: "Coffee",
        splits: [
          { account_id: groceries.guid, amount: "4.50" },
          { account_id: checking.guid, amount: "-4.50" },
        ],
      }),
    );
    expect(typeof result.transaction_id).toBe("string");
    expect(result.statement_id).toBe(statement.statement_id);

    const { document: after } = readBook(path);
    expect(after.transaction(result.transaction_id)?.statementGuid).toBe(
      statement.statement_id,
    );
  });

  it("previews without posting or tagging anything when dry_run is true", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const statement = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-02-01",
        period_end: "2026-02-28",
        beginning_balance: "2420.00",
        ending_balance: "2415.50",
      }),
    );

    const result = json(
      await importTransactionTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
        date: "2026-02-05",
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
    expect(after.transactions()).toHaveLength(2); // only the fixture's own two
  });

  it("errors on an unknown statement_id, touching nothing", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const result = await importTransactionTool.handler({
      book_id: bookId,
      statement_id: "nope",
      date: "2026-02-05",
      description: "Coffee",
      splits: [
        { account_id: groceries.guid, amount: "4.50" },
        { account_id: checking.guid, amount: "-4.50" },
      ],
    });
    expect(result.isError).toBe(true);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2);
  });

  it("still rejects unbalanced splits (reuses create_transaction's own validation)", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const statement = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-02-01",
        period_end: "2026-02-28",
        beginning_balance: "2420.00",
        ending_balance: "2415.50",
      }),
    );

    const result = await importTransactionTool.handler({
      book_id: bookId,
      statement_id: statement.statement_id,
      date: "2026-02-05",
      description: "Coffee",
      splits: [
        { account_id: groceries.guid, amount: "4.50" },
        { account_id: checking.guid, amount: "-4.00" },
      ],
    });
    expect(result.isError).toBe(true);
  });
});

describe("complete_statement_reconciliation", () => {
  it("reconciles every split of every tagged transaction when the balance matches", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const statement = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-02-01",
        period_end: "2026-02-28",
        beginning_balance: "2420.00",
        ending_balance: "2415.50",
      }),
    );
    const imported = json(
      await importTransactionTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
        date: "2026-02-05",
        description: "Coffee",
        splits: [
          { account_id: groceries.guid, amount: "4.50" },
          { account_id: checking.guid, amount: "-4.50" },
        ],
      }),
    );

    const result = json(
      await completeStatementReconciliationTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
      }),
    );
    expect(result.reconciled).toBe(true);
    expect(result.transactions_reconciled).toBe(1);
    expect(result.splits_reconciled).toBe(2);

    const { document: after } = readBook(path);
    const transaction = after.transaction(imported.transaction_id);
    for (const split of transaction?.splits ?? []) {
      expect(split.reconcileState).toBe("y");
      expect(split.reconcileDate).toBe(today());
    }

    const statementAfter = json(
      await getStatementTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
      }),
    );
    expect(statementAfter.reconciled_at).not.toBeNull();
  });

  it("leaves everything untouched when the balance does not match", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const statement = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-03-01",
        period_end: "2026-03-31",
        beginning_balance: "2420.00",
        ending_balance: "9999.99",
      }),
    );
    const imported = json(
      await importTransactionTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
        date: "2026-03-05",
        description: "Coffee",
        splits: [
          { account_id: groceries.guid, amount: "4.50" },
          { account_id: checking.guid, amount: "-4.50" },
        ],
      }),
    );

    const result = json(
      await completeStatementReconciliationTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
      }),
    );
    expect(result.reconciled).toBe(false);
    expect(result.difference).not.toBe("0.00");

    const { document: after } = readBook(path);
    const transaction = after.transaction(imported.transaction_id);
    for (const split of transaction?.splits ?? []) {
      expect(split.reconcileState).toBe("n");
    }

    const statementAfter = json(
      await getStatementTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
      }),
    );
    expect(statementAfter.reconciled_at).toBeNull();
  });

  it("does not persist reconciliation when dry_run is true", async () => {
    const { bookId, path } = setUpTempBook();
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const statement = json(
      await createStatementTool.handler({
        book_id: bookId,
        account_id: checking.guid,
        period_start: "2026-02-01",
        period_end: "2026-02-28",
        beginning_balance: "2420.00",
        ending_balance: "2415.50",
      }),
    );
    const imported = json(
      await importTransactionTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
        date: "2026-02-05",
        description: "Coffee",
        splits: [
          { account_id: groceries.guid, amount: "4.50" },
          { account_id: checking.guid, amount: "-4.50" },
        ],
      }),
    );

    const result = json(
      await completeStatementReconciliationTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
        dry_run: true,
      }),
    );
    expect(result.reconciled).toBe(true);
    expect(result.dry_run).toBe(true);

    const { document: after } = readBook(path);
    const transaction = after.transaction(imported.transaction_id);
    for (const split of transaction?.splits ?? []) {
      expect(split.reconcileState).toBe("n");
    }
    const statementAfter = json(
      await getStatementTool.handler({
        book_id: bookId,
        statement_id: statement.statement_id,
      }),
    );
    expect(statementAfter.reconciled_at).toBeNull();
  });

  it("errors on an unknown statement_id", async () => {
    const { bookId } = setUpTempBook();
    const result = await completeStatementReconciliationTool.handler({
      book_id: bookId,
      statement_id: "nope",
    });
    expect(result.isError).toBe(true);
  });
});
