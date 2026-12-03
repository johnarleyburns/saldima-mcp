// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readBook } from "../src/book-io.ts";
import { importSimplefinTransactionsTool } from "../src/tools/import-simplefin-transactions.ts";
import { linkSimplefinAccountTool } from "../src/tools/link-simplefin-account.ts";
import { listSimplefinAccountsTool } from "../src/tools/list-simplefin-accounts.ts";
import { setUpTempBook } from "./helpers.ts";

// biome-ignore lint/suspicious/noExplicitAny: test helper unpacking a tool's dynamically-shaped JSON result
function json(result: any): any {
  return JSON.parse(result.content[0]?.text ?? "null");
}

const SECRET = "s3cr3t-demo-password";
const ACCESS_URL = `https://demo-user:${SECRET}@bridge.simplefin.org/simplefin`;
const CLAIM_URL = "https://bridge.simplefin.org/simplefin/claim/token-abc";
const SETUP_TOKEN = Buffer.from(CLAIM_URL, "utf8").toString("base64");

/** Writes a SimpleFIN access URL directly into a temp book's registry file. */
function linkBook(
  configDir: string,
  bookId: string,
  accessUrl: string = ACCESS_URL,
): void {
  const configPath = `${configDir}/books.json`;
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const entry = config.books.find((b: { id: string }) => b.id === bookId);
  entry.simplefinAccessUrl = accessUrl;
  writeFileSync(configPath, JSON.stringify(config));
}

function stubAccountsResponse(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string) => {
      const requested = new URL(url.toString());
      if (requested.pathname.endsWith("/accounts")) {
        return new Response(JSON.stringify(body), { status });
      }
      throw new Error(`unexpected fetch to ${requested.pathname}`);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SALDIMA_MCP_BOOKS;
});

describe("link_simplefin_account", () => {
  it("dry_run only validates the token shape and never calls the network", async () => {
    const { bookId } = setUpTempBook();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = json(
      await linkSimplefinAccountTool.handler({
        book_id: bookId,
        setup_token: SETUP_TOKEN,
        dry_run: true,
      }),
    );
    expect(result).toEqual({ dry_run: true, book_id: bookId, would_claim: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("claims the token and stores the access URL against the book, without ever echoing it", async () => {
    const { bookId, configDir } = setUpTempBook();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL | string, init?: RequestInit) => {
        expect(url.toString()).toBe(CLAIM_URL);
        expect(init?.method).toBe("POST");
        return new Response(ACCESS_URL, { status: 200 });
      }),
    );

    const result = await linkSimplefinAccountTool.handler({
      book_id: bookId,
      setup_token: SETUP_TOKEN,
    });
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(json(result)).toEqual({ dry_run: false, book_id: bookId, linked: true });

    const config = JSON.parse(readFileSync(`${configDir}/books.json`, "utf8"));
    const entry = config.books.find((b: { id: string }) => b.id === bookId);
    expect(entry.simplefinAccessUrl).toBe(ACCESS_URL);
  });

  it("errors on an unknown book_id without calling the network", async () => {
    setUpTempBook();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await linkSimplefinAccountTool.handler({
      book_id: "nope",
      setup_token: SETUP_TOKEN,
    });
    expect(result.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces an already-used (403) token as a clear error", async () => {
    const { bookId } = setUpTempBook();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 403 })),
    );

    const result = await linkSimplefinAccountTool.handler({
      book_id: bookId,
      setup_token: SETUP_TOKEN,
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toMatch(/403/);
  });
});

describe("list_simplefin_accounts", () => {
  it("errors with guidance when the book has no linked access URL", async () => {
    const { bookId } = setUpTempBook();
    const result = await listSimplefinAccountsTool.handler({ book_id: bookId });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toMatch(/link_simplefin_account/);
  });

  it("lists linked accounts with balances, never echoing the access URL", async () => {
    const { bookId, configDir } = setUpTempBook();
    linkBook(configDir, bookId);

    stubAccountsResponse({
      accounts: [
        {
          id: "ACT-1",
          name: "Checking",
          currency: "USD",
          balance: "1234.56",
          transactions: [],
        },
      ],
    });

    const result = await listSimplefinAccountsTool.handler({ book_id: bookId });
    expect(JSON.stringify(result)).not.toContain(SECRET);
    const parsed = json(result);
    expect(parsed.accounts).toEqual([
      {
        simplefin_account_id: "ACT-1",
        name: "Checking",
        currency: "USD",
        balance: "1234.56",
      },
    ]);
  });

  it("surfaces a network failure as a tool error, not a crash", async () => {
    const { bookId, configDir } = setUpTempBook();
    linkBook(configDir, bookId);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    const result = await listSimplefinAccountsTool.handler({ book_id: bookId });
    expect(result.isError).toBe(true);
  });
});

describe("import_simplefin_transactions", () => {
  it("errors with guidance when the book has no linked access URL", async () => {
    const { bookId } = setUpTempBook();
    const result = await importSimplefinTransactionsTool.handler({
      book_id: bookId,
      simplefin_account_id: "ACT-1",
      account_id: "checking",
      counter_account_id: "uncategorized",
      start_date: "2026-01-01",
      end_date: "2026-01-31",
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toMatch(/link_simplefin_account/);
  });

  it("imports fresh transactions, skips pending, skips invalid amounts, and tags for dedup", async () => {
    const { bookId, configDir, path } = setUpTempBook();
    linkBook(configDir, bookId);
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    stubAccountsResponse({
      accounts: [
        {
          id: "ACT-1",
          name: "Checking",
          balance: "100.00",
          transactions: [
            {
              id: "TXN-fresh",
              description: "Coffee Shop",
              amount: "-4.50",
              posted: 1700000000,
            },
            {
              id: "TXN-pending",
              description: "Pending charge",
              amount: "-10.00",
              posted: 0,
            },
            {
              id: "TXN-bad-amount",
              description: "Garbled",
              amount: "not-a-number",
              posted: 1700000001,
            },
          ],
        },
      ],
    });

    const result = json(
      await importSimplefinTransactionsTool.handler({
        book_id: bookId,
        simplefin_account_id: "ACT-1",
        account_id: checking.guid,
        counter_account_id: groceries.guid,
        start_date: "2026-01-01",
        end_date: "2026-01-31",
      }),
    );
    expect(result).toMatchObject({
      fetched: 3,
      imported: 1,
      skipped_pending: 1,
      skipped_duplicate: 0,
      skipped_invalid_amount: ["TXN-bad-amount"],
    });

    const { document: after } = readBook(path);
    const imported = after.transactions().find((t) => t.simplefinId === "TXN-fresh");
    expect(imported).toBeDefined();
    expect(imported?.description).toBe("Coffee Shop");
    const checkingSplit = imported?.splits.find((s) => s.accountGuid === checking.guid);
    expect(checkingSplit?.value).toEqual({ num: -450n, denom: 100n });
  });

  it("re-syncing the same range never double-imports (real id-based dedup)", async () => {
    const { bookId, configDir, path } = setUpTempBook();
    linkBook(configDir, bookId);
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    const body = {
      accounts: [
        {
          id: "ACT-1",
          name: "Checking",
          balance: "100.00",
          transactions: [
            {
              id: "TXN-once",
              description: "Coffee Shop",
              amount: "-4.50",
              posted: 1700000000,
            },
          ],
        },
      ],
    };

    stubAccountsResponse(body);
    const first = json(
      await importSimplefinTransactionsTool.handler({
        book_id: bookId,
        simplefin_account_id: "ACT-1",
        account_id: checking.guid,
        counter_account_id: groceries.guid,
        start_date: "2026-01-01",
        end_date: "2026-01-31",
      }),
    );
    expect(first.imported).toBe(1);

    stubAccountsResponse(body);
    const second = json(
      await importSimplefinTransactionsTool.handler({
        book_id: bookId,
        simplefin_account_id: "ACT-1",
        account_id: checking.guid,
        counter_account_id: groceries.guid,
        start_date: "2026-01-01",
        end_date: "2026-01-31",
      }),
    );
    expect(second.imported).toBe(0);
    expect(second.skipped_duplicate).toBe(1);

    const { document: after } = readBook(path);
    expect(
      after.transactions().filter((t) => t.simplefinId === "TXN-once"),
    ).toHaveLength(1);
  });

  it("dry_run never posts or persists dedup state", async () => {
    const { bookId, configDir, path } = setUpTempBook();
    linkBook(configDir, bookId);
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    stubAccountsResponse({
      accounts: [
        {
          id: "ACT-1",
          name: "Checking",
          balance: "100.00",
          transactions: [
            {
              id: "TXN-preview",
              description: "Coffee Shop",
              amount: "-4.50",
              posted: 1700000000,
            },
          ],
        },
      ],
    });

    const result = json(
      await importSimplefinTransactionsTool.handler({
        book_id: bookId,
        simplefin_account_id: "ACT-1",
        account_id: checking.guid,
        counter_account_id: groceries.guid,
        start_date: "2026-01-01",
        end_date: "2026-01-31",
        dry_run: true,
      }),
    );
    expect(result.imported).toBe(1);
    expect(result.dry_run).toBe(true);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2); // only the fixture's own two
    expect(after.transactions().some((t) => t.simplefinId === "TXN-preview")).toBe(
      false,
    );
  });

  it("errors when the simplefin_account_id isn't among the linked accounts", async () => {
    const { bookId, configDir, path } = setUpTempBook();
    linkBook(configDir, bookId);
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    stubAccountsResponse({ accounts: [] });

    const result = await importSimplefinTransactionsTool.handler({
      book_id: bookId,
      simplefin_account_id: "ACT-missing",
      account_id: checking.guid,
      counter_account_id: groceries.guid,
      start_date: "2026-01-01",
      end_date: "2026-01-31",
    });
    expect(result.isError).toBe(true);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2);
  });

  it("errors on an unknown account_id/counter_account_id, touching nothing", async () => {
    const { bookId, configDir, path } = setUpTempBook();
    linkBook(configDir, bookId);

    stubAccountsResponse({
      accounts: [{ id: "ACT-1", name: "Checking", balance: "0.00", transactions: [] }],
    });

    const result = await importSimplefinTransactionsTool.handler({
      book_id: bookId,
      simplefin_account_id: "ACT-1",
      account_id: "nope",
      counter_account_id: "also-nope",
      start_date: "2026-01-01",
      end_date: "2026-01-31",
    });
    expect(result.isError).toBe(true);

    const { document: after } = readBook(path);
    expect(after.transactions()).toHaveLength(2);
  });

  it("surfaces a revoked/expired access URL (403) as a clear, credential-free error", async () => {
    const { bookId, configDir } = setUpTempBook();
    linkBook(configDir, bookId);
    stubAccountsResponse({}, 403);

    const result = await importSimplefinTransactionsTool.handler({
      book_id: bookId,
      simplefin_account_id: "ACT-1",
      account_id: "irrelevant-for-this-error",
      counter_account_id: "irrelevant-for-this-error",
      start_date: "2026-01-01",
      end_date: "2026-01-31",
    });
    expect(result.isError).toBe(true);
    const text = JSON.stringify(result);
    expect(text).toMatch(/revoked|expired/);
    expect(text).not.toContain(SECRET);
  });

  it("surfaces rate limiting (429) as a clear error", async () => {
    const { bookId, configDir } = setUpTempBook();
    linkBook(configDir, bookId);
    stubAccountsResponse({}, 429);

    const result = await importSimplefinTransactionsTool.handler({
      book_id: bookId,
      simplefin_account_id: "ACT-1",
      account_id: "irrelevant-for-this-error",
      counter_account_id: "irrelevant-for-this-error",
      start_date: "2026-01-01",
      end_date: "2026-01-31",
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toMatch(/rate-limited/);
  });

  it("reports an empty fetched-transaction list cleanly", async () => {
    const { bookId, configDir, path } = setUpTempBook();
    linkBook(configDir, bookId);
    const { document } = readBook(path);
    const checking = document.accounts().find((a) => a.name === "Checking");
    const groceries = document.accounts().find((a) => a.name === "Groceries");
    if (!checking || !groceries) throw new Error("fixture missing accounts");

    stubAccountsResponse({
      accounts: [{ id: "ACT-1", name: "Checking", balance: "0.00", transactions: [] }],
    });

    const result = json(
      await importSimplefinTransactionsTool.handler({
        book_id: bookId,
        simplefin_account_id: "ACT-1",
        account_id: checking.guid,
        counter_account_id: groceries.guid,
        start_date: "2026-01-01",
        end_date: "2026-01-31",
      }),
    );
    expect(result.isError).toBeUndefined();
    expect(result).toMatchObject({ fetched: 0, imported: 0 });
  });
});
