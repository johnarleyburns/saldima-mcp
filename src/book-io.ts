// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { GncXmlDocument } from "@saldima/gnucash";

function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Loads a `.gnucash` file (plain or gzip-compressed XML, matching what
 * desktop GnuCash itself accepts) fresh from disk. Books aren't cached
 * across tool calls, so edits made by another process (desktop GnuCash,
 * another MCP session) between calls are always picked up.
 */
export function readBook(path: string): {
  document: GncXmlDocument;
  wasGzipped: boolean;
} {
  const bytes = readFileSync(path);
  const wasGzipped = isGzip(bytes);
  const xml = (wasGzipped ? gunzipSync(bytes) : bytes).toString("utf8");
  return { document: GncXmlDocument.parse(xml), wasGzipped };
}

/**
 * Writes a book back to disk, preserving its original gzip-or-plain
 * encoding, via a write-to-temp-then-rename so a crash mid-write can never
 * leave a half-written book file.
 */
export function writeBook(
  path: string,
  document: GncXmlDocument,
  wasGzipped: boolean,
): void {
  const xml = document.serialize();
  const bytes = wasGzipped
    ? gzipSync(Buffer.from(xml, "utf8"))
    : Buffer.from(xml, "utf8");
  const tempPath = `${path}.saldima-mcp-tmp-${process.pid}`;
  writeFileSync(tempPath, bytes);
  renameSync(tempPath, path);
}
