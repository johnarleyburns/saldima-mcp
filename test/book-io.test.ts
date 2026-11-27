// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readBook, writeBook } from "../src/book-io.ts";
import { buildSampleBook } from "./helpers.ts";

describe("readBook / writeBook", () => {
  it("reads plain XML and reports wasGzipped: false", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-io-"));
    const path = join(dir, "book.gnucash");
    writeFileSync(path, buildSampleBook().serialize());
    const { document, wasGzipped } = readBook(path);
    expect(wasGzipped).toBe(false);
    expect(document.transactions()).toHaveLength(2);
  });

  it("reads gzip-compressed XML and reports wasGzipped: true", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-io-"));
    const path = join(dir, "book.gnucash");
    writeFileSync(path, gzipSync(Buffer.from(buildSampleBook().serialize(), "utf8")));
    const { document, wasGzipped } = readBook(path);
    expect(wasGzipped).toBe(true);
    expect(document.transactions()).toHaveLength(2);
  });

  it("writes back preserving plain encoding and round-trips", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-io-"));
    const path = join(dir, "book.gnucash");
    const document = buildSampleBook();
    writeFileSync(path, document.serialize());
    writeBook(path, document, false);
    const raw = readFileSync(path, "utf8");
    expect(raw.startsWith("<?xml")).toBe(true);
    const reread = readBook(path);
    expect(reread.wasGzipped).toBe(false);
    expect(reread.document.transactions()).toHaveLength(2);
  });

  it("writes back preserving gzip encoding and round-trips", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-io-"));
    const path = join(dir, "book.gnucash");
    const document = buildSampleBook();
    writeFileSync(path, gzipSync(Buffer.from(document.serialize(), "utf8")));
    writeBook(path, document, true);
    const reread = readBook(path);
    expect(reread.wasGzipped).toBe(true);
    expect(reread.document.transactions()).toHaveLength(2);
  });
});
