// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ImportFormatError,
  isOfx,
  parseImportAmount,
  parseImportDate,
  parseOfx,
  parseQif,
} from "../src/import-parse.ts";

function fixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)),
    "utf8",
  );
}

describe("parseImportDate", () => {
  it("reads ISO dates", () => {
    expect(parseImportDate("2024-01-15")).toBe("2024-01-15");
  });

  it("reads an OFX DTPOSTED-style timestamp", () => {
    expect(parseImportDate("20240115120000")).toBe("2024-01-15");
    expect(parseImportDate("20240116")).toBe("2024-01-16");
  });

  it("reads US-style slash dates, day-first when the first component exceeds 12", () => {
    expect(parseImportDate("01/15/2024")).toBe("2024-01-15");
    expect(parseImportDate("15/01/2024")).toBe("2024-01-15");
  });

  it("expands a two-digit year", () => {
    expect(parseImportDate("01/15/24")).toBe("2024-01-15");
    expect(parseImportDate("01/15/95")).toBe("1995-01-15");
  });

  it("rejects an invalid calendar date and unreadable text", () => {
    expect(parseImportDate("2024-02-30")).toBeNull();
    expect(parseImportDate("not a date")).toBeNull();
    expect(parseImportDate("")).toBeNull();
  });
});

describe("parseImportAmount", () => {
  it("reads a plain decimal, signed either way", () => {
    expect(parseImportAmount("42.50")).toBe("42.50");
    expect(parseImportAmount("-42.50")).toBe("-42.50");
    expect(parseImportAmount("+42.50")).toBe("42.50");
  });

  it("treats accounting parentheses as negative", () => {
    expect(parseImportAmount("(45.67)")).toBe("-45.67");
  });

  it("strips thousands separators and currency symbols", () => {
    expect(parseImportAmount("$1,500.00")).toBe("1500.00");
  });

  it("reads a European decimal comma", () => {
    expect(parseImportAmount("1.234,56")).toBe("1234.56");
  });

  it("rejects unreadable text", () => {
    expect(parseImportAmount("not-a-number")).toBeNull();
    expect(parseImportAmount("")).toBeNull();
  });
});

describe("parseQif", () => {
  it("reads dates, exact amounts, payees, memos and references", () => {
    const result = parseQif(fixture("sample.qif"));
    expect(result.rows).toHaveLength(3);
    expect(result.warnings).toHaveLength(0);
    expect(result.rows[0]).toEqual({
      date: "2024-01-15",
      amount: "-45.67",
      payee: "Grocery Mart",
      memo: "Groceries",
      reference: "1234",
    });
    expect(result.rows.map((row) => row.amount)).toEqual([
      "-45.67",
      "1500.00",
      "-100.00",
    ]);
  });

  it("tolerates an L category line (read, never mapped) without a warning", () => {
    const result = parseQif(fixture("sample.qif"));
    // The "[Savings]" transfer-category record still parses fully --
    // category text itself is never surfaced (see import-parse.ts).
    expect(result.rows[2]?.payee).toBe("Transfer");
  });

  it("skips records without a usable date or amount, reporting each", () => {
    const result = parseQif(fixture("malformed.qif"));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.payee).toBe("Good");
    expect(result.warnings).toEqual([
      "record 1: skipped (no valid amount)",
      "record 2: skipped (no valid date)",
    ]);
  });

  it("keeps the final record even without a terminating ^ line", () => {
    const result = parseQif(
      "!Type:Bank\nD01/01/2024\nT5.00\nPGift\n^\nD01/02/2024\nT6.00\nPFinal",
    );
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1]?.payee).toBe("Final");
  });

  it("skips a zero-amount record with a warning, alongside a usable one", () => {
    const result = parseQif(
      "!Type:Bank\nD01/01/2024\nT0.00\nPNothing\n^\nD01/02/2024\nT1.00\nPSomething\n^\n",
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.payee).toBe("Something");
    expect(result.warnings).toEqual(["record 1: skipped (zero amount)"]);
  });

  it("throws ImportFormatError when every record is unusable (e.g. all zero-amount)", () => {
    expect(() => parseQif("!Type:Bank\nD01/01/2024\nT0.00\nPNothing\n^\n")).toThrow(
      ImportFormatError,
    );
  });

  it("throws ImportFormatError when no row is usable", () => {
    expect(() => parseQif("not a qif file")).toThrow(ImportFormatError);
  });
});

describe("isOfx", () => {
  it("detects SGML and XML OFX headers", () => {
    expect(isOfx(fixture("sample.ofx"))).toBe(true);
    expect(isOfx('<?xml version="1.0"?><OFX></OFX>')).toBe(true);
  });

  it("rejects plain text", () => {
    expect(isOfx("just some text")).toBe(false);
  });
});

describe("parseOfx", () => {
  it("reads SGML (unclosed-tag) bank transactions", () => {
    const result = parseOfx(fixture("sample.ofx"));
    expect(result.rows).toHaveLength(2);
    expect(result.warnings).toHaveLength(0);
    expect(result.rows[0]).toEqual({
      date: "2024-01-15",
      amount: "-45.67",
      payee: "Grocery Mart",
      memo: "Card",
      reference: "abc123",
    });
  });

  it("reads closed-tag XML bank transactions", () => {
    const result = parseOfx(
      "<OFX><BANKTRANLIST>" +
        "<STMTTRN><DTPOSTED>20240115</DTPOSTED><TRNAMT>-45.67</TRNAMT>" +
        "<NAME>Grocery Mart</NAME></STMTTRN>" +
        "</BANKTRANLIST></OFX>",
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.payee).toBe("Grocery Mart");
  });

  it("skips an invalid date, invalid amount and zero amount, reporting each, and falls back to PAYEE/CHECKNUM", () => {
    const result = parseOfx(fixture("malformed.ofx"));
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({
      date: "2024-01-02",
      amount: "2.00",
      payee: "Payee Co",
      memo: "",
      reference: "77",
    });
    expect(result.warnings).toEqual([
      "transaction 1: skipped (invalid date)",
      "transaction 2: skipped (invalid amount)",
      "transaction 3: skipped (zero amount)",
    ]);
  });

  it("throws ImportFormatError when there are no STMTTRN blocks at all", () => {
    expect(() => parseOfx("<OFX></OFX>")).toThrow(ImportFormatError);
  });

  it("throws ImportFormatError when every block is unusable", () => {
    expect(() => parseOfx("<OFX><STMTTRN><DTPOSTED>bad</STMTTRN></OFX>")).toThrow(
      ImportFormatError,
    );
  });
});
