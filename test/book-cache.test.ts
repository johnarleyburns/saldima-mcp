// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync, utimesSync, writeFileSync } from "node:fs";
import { GncXmlDocument } from "@saldima/gnucash";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAccountTool } from "../src/tools/create-account.ts";
import { listAccountsTool } from "../src/tools/list-accounts.ts";
import { reconcileSplitTool } from "../src/tools/reconcile-split.ts";
import { searchTransactionsTool } from "../src/tools/search-transactions.ts";
import { setUpTempBook } from "./helpers.ts";

// biome-ignore lint/suspicious/noExplicitAny: test helper unpacking a tool's dynamically-shaped JSON result
function json(result: any): any {
  return JSON.parse(result.content[0]?.text ?? "null");
}

afterEach(() => {
  delete process.env.SALDIMA_MCP_BOOKS;
  vi.restoreAllMocks();
});

describe("book cache", () => {
  it("reuses the parsed document across consecutive read calls when the file hasn't changed", async () => {
    const { bookId } = setUpTempBook();
    const parseSpy = vi.spyOn(GncXmlDocument, "parse");

    await listAccountsTool.handler({ book_id: bookId });
    await listAccountsTool.handler({ book_id: bookId });
    await listAccountsTool.handler({ book_id: bookId });

    expect(parseSpy).toHaveBeenCalledTimes(1);
  });

  it("reparses when another process edits the file between calls", async () => {
    const { bookId, path } = setUpTempBook();
    const parseSpy = vi.spyOn(GncXmlDocument, "parse");

    await listAccountsTool.handler({ book_id: bookId });
    expect(parseSpy).toHaveBeenCalledTimes(1);

    // Simulate a different process (desktop GnuCash, another MCP session)
    // rewriting the file -- same bytes is fine, a bumped mtime is enough.
    const xml = readFileSync(path, "utf8");
    writeFileSync(path, xml);
    const bumped = new Date(Date.now() + 5000);
    utimesSync(path, bumped, bumped);

    await listAccountsTool.handler({ book_id: bookId });
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it("a real write updates the cache so the next read reuses it instead of reparsing", async () => {
    const { bookId } = setUpTempBook();
    const parseSpy = vi.spyOn(GncXmlDocument, "parse");

    await createAccountTool.handler({
      book_id: bookId,
      name: "Savings",
      type: "BANK",
    });
    expect(parseSpy).toHaveBeenCalledTimes(1); // the write's own fresh-cache-miss parse

    const after = json(await listAccountsTool.handler({ book_id: bookId }));
    expect(parseSpy).toHaveBeenCalledTimes(1); // no reparse: the write refreshed the cache
    expect(after.accounts.some((a: { name: string }) => a.name === "Savings")).toBe(
      true,
    );
  });

  it("a write whose mutation throws invalidates the cache instead of serving a half-mutated document", async () => {
    const { bookId } = setUpTempBook();
    const parseSpy = vi.spyOn(GncXmlDocument, "parse");

    await listAccountsTool.handler({ book_id: bookId });
    expect(parseSpy).toHaveBeenCalledTimes(1);

    const errorResult = await reconcileSplitTool.handler({
      book_id: bookId,
      transaction_id: "nonexistent-transaction-guid",
      account_id: "nonexistent-account-guid",
      state: "c",
    });
    expect(errorResult.isError).toBe(true);

    // The failed write must have invalidated the cache: the next read reparses
    // rather than risk serving a document the failed write partially touched.
    await listAccountsTool.handler({ book_id: bookId });
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it("a dry-run write never mutates the cached document or affects later reads", async () => {
    const { bookId } = setUpTempBook();

    const accounts = json(await listAccountsTool.handler({ book_id: bookId }));
    const checking = accounts.accounts.find(
      (a: { name: string }) => a.name === "Checking",
    );
    const before = json(
      await searchTransactionsTool.handler({
        book_id: bookId,
        account_id: checking.guid,
      }),
    );
    const transaction = before.transactions[0];

    const dryRunResult = json(
      await reconcileSplitTool.handler({
        book_id: bookId,
        transaction_id: transaction.guid,
        account_id: checking.guid,
        state: "y",
        reconcile_date: "2026-01-05",
        dry_run: true,
      }),
    );
    expect(dryRunResult.dry_run).toBe(true);

    const after = json(
      await searchTransactionsTool.handler({
        book_id: bookId,
        account_id: checking.guid,
      }),
    );
    const afterSplit = after.transactions
      .find((t: { guid: string }) => t.guid === transaction.guid)
      .splits.find((s: { accountGuid: string }) => s.accountGuid === checking.guid);
    expect(afterSplit.reconcileState).not.toBe("y");
  });
});
