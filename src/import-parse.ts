// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Hand-rolled OFX/QIF parsing. These are the same two behaviors
 * `saldima-ios`'s `ImportQif.swift`/`ImportOfx.swift` implement (themselves
 * ported from the web track's `packages/importers/src/{qif,ofx}.ts`) --
 * this module mirrors that parsing/warning behavior for feature parity, not
 * any shared code (there is none to share across Swift and TypeScript).
 *
 * Deliberately out of scope for v1 (see README): QIF category (`L`) and
 * split (`S`/`$`) lines, and OFX `CATEGORY`-style fields. Nothing here does
 * automatic category-to-account mapping -- every parsed row's "other side"
 * is decided entirely by the caller's `default_account_id` (see
 * `import-file.ts`), so category text is read by neither parser.
 */

export class ImportFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportFormatError";
  }
}

export interface ParsedImportRow {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  /** A plain signed decimal string, e.g. "-42.50". */
  readonly amount: string;
  readonly payee: string;
  readonly memo: string;
  readonly reference: string;
}

export interface ImportParseResult {
  readonly rows: readonly ParsedImportRow[];
  /** One entry per line/record that was skipped, in file order -- never silent. */
  readonly warnings: readonly string[];
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    default:
      return 30;
  }
}

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(
    day,
  ).padStart(2, "0")}`;
}

function fullYear(value: number, digits: number): number {
  if (digits === 4) return value;
  return value >= 70 ? 1900 + value : 2000 + value;
}

const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["‘", "’"],
];

function stripSurroundingQuotes(text: string): string {
  let value = text;
  for (;;) {
    if (value.length < 2) return value;
    const first = value[0];
    const last = value[value.length - 1];
    const match = QUOTE_PAIRS.some((pair) => pair[0] === first && pair[1] === last);
    if (!match) return value;
    value = value.slice(1, -1).trim();
  }
}

const OFX_STAMP_PATTERN = /^(\d{4})(\d{2})(\d{2})/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const NUMERIC_DATE_PATTERN = /^(\d{1,4})[/.'-](\d{1,2})[/.'-](\d{1,4})$/;

/**
 * Supports ISO dates, OFX `DTPOSTED`-style timestamps and numeric US/
 * European slash dates (day-first disambiguated when the first component
 * exceeds 12), matching the subset of `saldima-ios`'s `parseImportDate`
 * that applies to structured files -- month-name dates and year inference
 * are a Local-AI-extraction concern this module never sees.
 */
export function parseImportDate(text: string): string | null {
  const value = stripSurroundingQuotes(text.trim());
  if (value === "") return null;

  const stampMatch = OFX_STAMP_PATTERN.exec(value);
  if (stampMatch) {
    return isoDate(Number(stampMatch[1]), Number(stampMatch[2]), Number(stampMatch[3]));
  }

  const isoMatch = ISO_DATE_PATTERN.exec(value);
  if (isoMatch) {
    return isoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const numericMatch = NUMERIC_DATE_PATTERN.exec(value);
  if (!numericMatch) return null;
  const firstText = numericMatch[1] ?? "";
  const first = Number(firstText);
  const middle = Number(numericMatch[2]);
  const thirdText = numericMatch[3] ?? "";
  const third = Number(thirdText);

  if (firstText.length === 4) {
    return isoDate(first, middle, third);
  }
  const year = fullYear(third, thirdText.length);
  if (first > 12) {
    return isoDate(year, middle, first);
  }
  return isoDate(year, first, middle);
}

function stripAmountNoise(value: string): string {
  return value.replace(/[\s']/gu, "").replace(/[\p{Sc}A-Za-z]/gu, "");
}

type DecimalSeparator = "comma" | "dot" | "none";

function decimalSeparator(value: string): DecimalSeparator {
  const commaIndex = value.lastIndexOf(",");
  const dotIndex = value.lastIndexOf(".");
  if (commaIndex !== -1 && dotIndex !== -1) {
    return commaIndex > dotIndex ? "comma" : "dot";
  }
  if (commaIndex !== -1) {
    const digitsAfter = value.length - commaIndex - 1;
    const parts = value.split(",");
    return parts.length === 2 && digitsAfter > 0 && digitsAfter <= 2 ? "comma" : "none";
  }
  return value.split(".").length > 2 ? "none" : "dot";
}

function isUnsignedDecimal(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 1 && parts.length !== 2) return false;
  const whole = parts[0] ?? "";
  if (whole === "" || !/^\d+$/.test(whole)) return false;
  if (parts.length === 2) {
    const fraction = parts[1] ?? "";
    if (fraction === "" || !/^\d+$/.test(fraction)) return false;
  }
  return true;
}

/** True once normalized to an unsigned decimal whose digits are all zero. */
function isZeroDecimal(value: string): boolean {
  return /^0+(\.0+)?$/.test(value);
}

/**
 * Reads a bank amount exactly, handling currency symbols, thousands
 * separators, European decimal commas, a leading/trailing sign and
 * accounting parentheses -- the subset of `saldima-ios`'s
 * `parseImportAmount` needed here. Returns a plain decimal string (never a
 * `Money`): the caller resolves the book's own commodity fraction and
 * parses it the same way every other money input in this server does.
 */
export function parseImportAmount(text: string): string | null {
  let value = text.trim();
  if (value === "") return null;

  let negative = false;
  if (value.length >= 2 && value.startsWith("(") && value.endsWith(")")) {
    negative = true;
    value = value.slice(1, -1);
  }
  value = stripAmountNoise(value);

  if (value.startsWith("+")) {
    value = value.slice(1);
  }
  if (value.startsWith("-")) {
    negative = !negative;
    value = value.slice(1);
  }
  if (value.endsWith("-")) {
    negative = !negative;
    value = value.slice(0, -1);
  }

  const separator = decimalSeparator(value);
  const normalised =
    separator === "comma"
      ? value.replaceAll(".", "").replaceAll(",", ".")
      : separator === "dot"
        ? value.replaceAll(",", "")
        : value.replaceAll(",", "").replaceAll(".", "");

  if (!isUnsignedDecimal(normalised)) return null;
  if (isZeroDecimal(normalised)) return normalised;
  return negative ? `-${normalised}` : normalised;
}

function isZeroAmount(amount: string): boolean {
  return isZeroDecimal(amount.startsWith("-") ? amount.slice(1) : amount);
}

interface QifRecord {
  date: string;
  amount: string | null;
  payee: string;
  memo: string;
  reference: string;
}

function emptyQifRecord(): QifRecord {
  return { date: "", amount: null, payee: "", memo: "", reference: "" };
}

/**
 * Parses the basic QIF transaction fields (date, amount, payee, memo,
 * reference). `S`/`$` split lines and `L` category lines are recognised
 * only so they don't trip the "unknown line" case -- their content is
 * never read (see this file's top comment).
 */
export function parseQif(text: string): ImportParseResult {
  const rows: ParsedImportRow[] = [];
  const warnings: string[] = [];
  let record = emptyQifRecord();
  let recordNumber = 1;

  const finish = () => {
    const date = parseImportDate(record.date);
    if (date === null) {
      warnings.push(`record ${recordNumber}: skipped (no valid date)`);
    } else if (record.amount === null) {
      warnings.push(`record ${recordNumber}: skipped (no valid amount)`);
    } else if (isZeroAmount(record.amount)) {
      warnings.push(`record ${recordNumber}: skipped (zero amount)`);
    } else {
      rows.push({
        date,
        amount: record.amount,
        payee: record.payee,
        memo: record.memo,
        reference: record.reference,
      });
    }
    recordNumber += 1;
    record = emptyQifRecord();
  };

  const normalised = text.replace(/\r\n/gu, "\n").replace(/\r/gu, "\n");

  for (const raw of normalised.split("\n")) {
    if (raw.startsWith("!") || raw.trim() === "") continue;
    if (raw.startsWith("^")) {
      finish();
      continue;
    }
    if (raw.startsWith("S") || raw.startsWith("$") || raw.startsWith("L")) {
      // Category/split lines: recognised, not mapped (see this file's top comment).
      continue;
    }
    const value = raw.slice(1).trim();
    if (raw.startsWith("D")) record.date = value;
    else if (raw.startsWith("T")) record.amount = parseImportAmount(value);
    else if (raw.startsWith("P")) record.payee = value;
    else if (raw.startsWith("M")) record.memo = value;
    else if (raw.startsWith("N")) record.reference = value;
  }

  // A final record without its own `^` terminator is still a record.
  if (record.date !== "" || record.amount !== null || record.payee !== "") {
    finish();
  }

  if (rows.length === 0) throw new ImportFormatError("No QIF transactions found.");
  return { rows, warnings };
}

function stripOfxTags(value: string): string {
  let result = "";
  let insideTag = false;
  for (const character of value) {
    if (character === "<") {
      insideTag = true;
      result += " ";
      continue;
    }
    if (character === ">") {
      insideTag = false;
      continue;
    }
    if (!insideTag) result += character;
  }
  return result
    .split(/\s+/u)
    .filter((part) => part !== "")
    .join(" ");
}

function ofxField(block: string, name: string): string {
  const withClose = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "iu");
  const closeMatch = withClose.exec(block);
  if (closeMatch) return stripOfxTags(closeMatch[1] ?? "");
  const withoutClose = new RegExp(`<${name}\\b[^>]*>([^<\\r\\n]*)`, "iu");
  const openMatch = withoutClose.exec(block);
  if (openMatch) return stripOfxTags(openMatch[1] ?? "");
  return "";
}

function ofxStatementBlocks(text: string): string[] {
  const marker = /<STMTTRN\b[^>]*>/giu;
  const closer = /<\/STMTTRN>/giu;
  const starts: number[] = [];
  for (const match of text.matchAll(marker)) {
    starts.push((match.index ?? 0) + match[0].length);
  }
  return starts.map((start, index) => {
    const end =
      index + 1 < starts.length ? (starts[index + 1] ?? text.length) : text.length;
    return text.slice(start, end).replace(closer, "");
  });
}

/** `OFXHEADER` (SGML) or an `<OFX` root element (XML) within the first 4096 characters. */
export function isOfx(text: string): boolean {
  const head = text.slice(0, 4096);
  const lowered = head.toLowerCase();
  if (lowered.includes("ofxheader")) return true;
  let index = 0;
  for (;;) {
    const found = lowered.indexOf("<ofx", index);
    if (found === -1) return false;
    const next = lowered[found + 4];
    if (next === undefined || /\s/u.test(next) || next === ">") return true;
    index = found + 4;
  }
}

/**
 * Reads both OFX 1.x SGML (unclosed tags) and OFX 2.x XML statements. Only
 * the basic transaction fields are read (date, amount, payee/name, memo,
 * reference) -- `CATEGORY`-style fields are never mapped (see this file's
 * top comment).
 */
export function parseOfx(text: string): ImportParseResult {
  const blocks = ofxStatementBlocks(text);
  if (blocks.length === 0) throw new ImportFormatError("No OFX transactions found.");

  const rows: ParsedImportRow[] = [];
  const warnings: string[] = [];

  blocks.forEach((block, index) => {
    const date = parseImportDate(ofxField(block, "DTPOSTED"));
    if (date === null) {
      warnings.push(`transaction ${index + 1}: skipped (invalid date)`);
      return;
    }
    const amount = parseImportAmount(ofxField(block, "TRNAMT"));
    if (amount === null) {
      warnings.push(`transaction ${index + 1}: skipped (invalid amount)`);
      return;
    }
    if (isZeroAmount(amount)) {
      warnings.push(`transaction ${index + 1}: skipped (zero amount)`);
      return;
    }
    const name = ofxField(block, "NAME");
    const fitid = ofxField(block, "FITID");
    rows.push({
      date,
      amount,
      payee: name === "" ? ofxField(block, "PAYEE") : name,
      memo: ofxField(block, "MEMO"),
      reference: fitid === "" ? ofxField(block, "CHECKNUM") : fitid,
    });
  });

  if (rows.length === 0)
    throw new ImportFormatError("No usable OFX transactions found.");
  return { rows, warnings };
}
