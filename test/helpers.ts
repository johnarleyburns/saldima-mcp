// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { GncXmlDocument, newGuid } from "@saldima/gnucash";

const FIXTURE_PATH = fileURLToPath(
  new URL("./fixtures/empty-book.xml", import.meta.url),
);
export const ROOT_GUID = "00000000000000000000000000000000";

/** A book with Root, Assets:Checking, Income:Salary, Expenses:Groceries and one transaction. */
export function buildSampleBook(): GncXmlDocument {
  const document = GncXmlDocument.parse(readFileSync(FIXTURE_PATH, "utf8"));
  const usd = { space: "ISO4217", id: "USD" };
  const checking = document.createAccount(
    {
      name: "Checking",
      type: "BANK",
      parentGuid: ROOT_GUID,
      commodity: usd,
      commodityScu: 100,
    },
    newGuid(),
  );
  const salary = document.createAccount(
    {
      name: "Salary",
      type: "INCOME",
      parentGuid: ROOT_GUID,
      commodity: usd,
      commodityScu: 100,
    },
    newGuid(),
  );
  const groceries = document.createAccount(
    {
      name: "Groceries",
      type: "EXPENSE",
      parentGuid: ROOT_GUID,
      commodity: usd,
      commodityScu: 100,
    },
    newGuid(),
  );
  document.postTransaction(
    {
      currency: usd,
      datePosted: "2026-01-05 10:00:00 +0000",
      dateEntered: "2026-01-05 10:00:00 +0000",
      description: "January paycheck",
      splits: [
        { accountGuid: checking.guid, value: { num: 250000n, denom: 100n } },
        { accountGuid: salary.guid, value: { num: -250000n, denom: 100n } },
      ],
    },
    { transaction: newGuid(), splits: [newGuid(), newGuid()] },
  );
  document.postTransaction(
    {
      currency: usd,
      datePosted: "2026-01-10 10:00:00 +0000",
      dateEntered: "2026-01-10 10:00:00 +0000",
      description: "Grocery run",
      splits: [
        { accountGuid: groceries.guid, value: { num: 8000n, denom: 100n } },
        { accountGuid: checking.guid, value: { num: -8000n, denom: 100n } },
      ],
    },
    { transaction: newGuid(), splits: [newGuid(), newGuid()] },
  );
  return document;
}

export interface TempBook {
  readonly bookId: string;
  readonly path: string;
  readonly configDir: string;
}

/** Writes a sample book plus a book registry to a fresh temp dir, and points SALDIMA_MCP_BOOKS at it. */
export function setUpTempBook(options?: { gzip?: boolean }): TempBook {
  const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-test-"));
  const bookPath = join(dir, "book.gnucash");
  const document = buildSampleBook();
  const xml = document.serialize();
  writeFileSync(bookPath, options?.gzip ? gzipSync(Buffer.from(xml, "utf8")) : xml);

  const configPath = join(dir, "books.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      books: [{ id: "test-book", path: bookPath, label: "Test Book" }],
    }),
  );
  process.env.SALDIMA_MCP_BOOKS = configPath;
  return { bookId: "test-book", path: bookPath, configDir: dir };
}
