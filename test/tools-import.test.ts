// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { readBook } from "../src/book-io.ts";
import { importOfxTool } from "../src/tools/import-ofx.ts";
import { importQifTool } from "../src/tools/import-qif.ts";
import { setUpTempBook } from "./helpers.ts";

// biome-ignore lint/suspicious/noExplicitAny: test helper unpacking a tool's dynamically-shaped JSON result
function json(result: any): any {
  return JSON.parse(result.content[0]?.text ?? "null");
}

afterEach(() => {
  delete process.env.SALDIMA_MCP_BOOKS;
});

function guidFor(bookPath: string, name: string): string {
  const { document } = readBook(bookPath);
  const account = document.accounts().find((a) => a.name === name);
  if (!account) throw new Error(`fixture missing ${name}`);
  return account.guid;
}

function fixturePath(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

function tempFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-import-test-"));
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

describe("import_ofx", () => {
  it("posts one transaction per usable row, with the other side on default_account_id", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");

    const result = json(
      await importOfxTool.handler({
        book_id: bookId,
        path: fixturePath("sample.ofx"),
        account_id: checking,
        default_account_id: groceries,
      }),
    );

    expect(result.dry_run).toBe(false);
    expect(result.rows_parsed).toBe(2);
    expect(result.imported).toBe(2);
    expect(result.skipped_duplicates).toBe(0);
    expect(result.date_range).toEqual({ from: "2024-01-15", to: "2024-01-16" });
    expect(result.parse_warnings).toEqual([]);
    expect(
      result.transactions.every((t: { transaction_id?: string }) => t.transaction_id),
    ).toBe(true);

    const { document } = readBook(path);
    expect(document.transactions()).toHaveLength(4);
    const posted = document.transaction(result.transactions[0].transaction_id);
    expect(posted?.description).toBe("Grocery Mart — Card");
    expect(posted?.splits.map((s) => s.accountGuid).sort()).toEqual(
      [checking, groceries].sort(),
    );
  });

  it("reports unparseable rows without silently dropping them", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");

    const result = json(
      await importOfxTool.handler({
        book_id: bookId,
        path: fixturePath("malformed.ofx"),
        account_id: checking,
        default_account_id: groceries,
      }),
    );

    expect(result.rows_parsed).toBe(1);
    expect(result.imported).toBe(1);
    expect(result.parse_warnings).toEqual([
      "transaction 1: skipped (invalid date)",
      "transaction 2: skipped (invalid amount)",
      "transaction 3: skipped (zero amount)",
    ]);
  });

  it("dry_run parses and validates without posting or saving", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");

    const result = json(
      await importOfxTool.handler({
        book_id: bookId,
        path: fixturePath("sample.ofx"),
        account_id: checking,
        default_account_id: groceries,
        dry_run: true,
      }),
    );

    expect(result.dry_run).toBe(true);
    expect(result.imported).toBe(2);
    expect(
      result.transactions.every((t: { transaction_id?: string }) => !t.transaction_id),
    ).toBe(true);

    const { document } = readBook(path);
    expect(document.transactions()).toHaveLength(2);
  });

  it("flags a likely duplicate and skips posting it by default, but can be told to include it", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const salary = guidFor(path, "Salary");
    // The fixture book already has a +2500.00 Checking split on 2026-01-05
    // ("January paycheck"); this row is one day away with the same amount.
    const ofx = [
      "<OFX><BANKTRANLIST>",
      "<STMTTRN><DTPOSTED>20260106</DTPOSTED><TRNAMT>2500.00</TRNAMT>" +
        "<NAME>Maybe Duplicate Paycheck</NAME></STMTTRN>",
      "</BANKTRANLIST></OFX>",
    ].join("\n");
    const ofxPath = tempFile("duplicate.ofx", ofx);

    const skipped = json(
      await importOfxTool.handler({
        book_id: bookId,
        path: ofxPath,
        account_id: checking,
        default_account_id: salary,
      }),
    );
    expect(skipped.imported).toBe(0);
    expect(skipped.skipped_duplicates).toBe(1);
    expect(skipped.transactions[0]).toMatchObject({
      possible_duplicate: true,
      included: false,
    });
    expect(readBook(path).document.transactions()).toHaveLength(2);

    const included = json(
      await importOfxTool.handler({
        book_id: bookId,
        path: ofxPath,
        account_id: checking,
        default_account_id: salary,
        include_duplicates: true,
      }),
    );
    expect(included.imported).toBe(1);
    expect(included.skipped_duplicates).toBe(0);
    expect(included.transactions[0]).toMatchObject({
      possible_duplicate: true,
      included: true,
    });
    expect(readBook(path).document.transactions()).toHaveLength(3);
  });

  it("returns a tool error for an unknown account_id rather than guessing", async () => {
    const { bookId, path } = setUpTempBook();
    const groceries = guidFor(path, "Groceries");
    const result = await importOfxTool.handler({
      book_id: bookId,
      path: fixturePath("sample.ofx"),
      account_id: "does-not-exist",
      default_account_id: groceries,
    });
    expect(result.isError).toBe(true);
  });

  it("returns a tool error for an unknown default_account_id", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const result = await importOfxTool.handler({
      book_id: bookId,
      path: fixturePath("sample.ofx"),
      account_id: checking,
      default_account_id: "does-not-exist",
    });
    expect(result.isError).toBe(true);
  });

  it("returns a tool error when the file can't be read", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");
    const result = await importOfxTool.handler({
      book_id: bookId,
      path: "/nonexistent/path/statement.ofx",
      account_id: checking,
      default_account_id: groceries,
    });
    expect(result.isError).toBe(true);
  });

  it("rejects a file with no usable OFX transactions", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");
    const emptyOfxPath = tempFile("empty.ofx", "<OFX></OFX>");
    const result = await importOfxTool.handler({
      book_id: bookId,
      path: emptyOfxPath,
      account_id: checking,
      default_account_id: groceries,
    });
    expect(result.isError).toBe(true);
  });
});

describe("import_qif", () => {
  it("posts one transaction per usable record, with the other side on default_account_id", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");

    const result = json(
      await importQifTool.handler({
        book_id: bookId,
        path: fixturePath("sample.qif"),
        account_id: checking,
        default_account_id: groceries,
      }),
    );

    expect(result.rows_parsed).toBe(3);
    expect(result.imported).toBe(3);
    expect(result.date_range).toEqual({ from: "2024-01-15", to: "2024-01-17" });

    const { document } = readBook(path);
    expect(document.transactions()).toHaveLength(5);
  });

  it("reports malformed records without silently dropping them", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");

    const result = json(
      await importQifTool.handler({
        book_id: bookId,
        path: fixturePath("malformed.qif"),
        account_id: checking,
        default_account_id: groceries,
      }),
    );

    expect(result.rows_parsed).toBe(1);
    expect(result.parse_warnings).toEqual([
      "record 1: skipped (no valid amount)",
      "record 2: skipped (no valid date)",
    ]);
  });

  it("dry_run never writes to disk", async () => {
    const { bookId, path } = setUpTempBook();
    const checking = guidFor(path, "Checking");
    const groceries = guidFor(path, "Groceries");

    const result = json(
      await importQifTool.handler({
        book_id: bookId,
        path: fixturePath("sample.qif"),
        account_id: checking,
        default_account_id: groceries,
        dry_run: true,
      }),
    );

    expect(result.dry_run).toBe(true);
    expect(readBook(path).document.transactions()).toHaveLength(2);
  });
});
