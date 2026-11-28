// SPDX-License-Identifier: AGPL-3.0-only

import type { GncXmlDocument } from "@saldima/gnucash";
import { invalidateCache, readBookCached, updateCache } from "./book-cache.ts";
import { readBook, writeBook } from "./book-io.ts";
import { findBookConfig, loadBookConfig } from "./config.ts";
import type { ToolResult } from "./tool-types.ts";

export function textResult(value: unknown): ToolResult {
  return {
    content: [
      {
        type: "text",
        text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
      },
    ],
  };
}

export function errorResult(error: unknown): ToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
}

/**
 * Read-only tools: loads the named book -- reusing the last parsed copy
 * when the file hasn't changed since (see `book-cache.ts`) -- runs `fn`,
 * and never writes anything back.
 */
export async function withBook(
  bookId: string,
  fn: (document: GncXmlDocument) => unknown,
): Promise<ToolResult> {
  try {
    const entry = findBookConfig(loadBookConfig(), bookId);
    const { document } = readBookCached(entry.path);
    return textResult(fn(document));
  } catch (error) {
    return errorResult(error);
  }
}

/**
 * Write tools: runs `fn` against the in-memory document, and -- unless
 * `dryRun` -- serializes and saves it back to disk (preserving its
 * original gzip-or-plain encoding) before returning `fn`'s result
 * alongside the `dry_run` flag that was actually applied.
 *
 * A `dryRun` call always gets a fresh, standalone parse that's never
 * cached and never shared: some tools validate and mutate in the same
 * step regardless of `dry_run` (only skipping the final disk write), so a
 * dry run must never be able to leave a stray mutation sitting in the
 * document other calls reuse. A real write reuses the cache as its
 * mutation target when valid (the common case, and the whole point of
 * this cache: repeated reads/writes in one session skip reparsing), then
 * refreshes the cache from what was actually written. If `fn` throws
 * partway through a real write, the cache is dropped rather than risk
 * serving a document that was mutated but never saved.
 */
export async function withBookWrite(
  bookId: string,
  dryRun: boolean,
  fn: (document: GncXmlDocument) => Record<string, unknown>,
): Promise<ToolResult> {
  try {
    const entry = findBookConfig(loadBookConfig(), bookId);
    if (dryRun) {
      const { document } = readBook(entry.path);
      return textResult({ dry_run: true, ...fn(document) });
    }
    const { document, wasGzipped } = readBookCached(entry.path);
    let result: Record<string, unknown>;
    try {
      result = fn(document);
    } catch (error) {
      invalidateCache(entry.path);
      throw error;
    }
    writeBook(entry.path, document, wasGzipped);
    updateCache(entry.path, document, wasGzipped);
    return textResult({ dry_run: false, ...result });
  } catch (error) {
    return errorResult(error);
  }
}
