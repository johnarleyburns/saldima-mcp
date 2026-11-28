// SPDX-License-Identifier: AGPL-3.0-only

import { statSync } from "node:fs";
import type { GncXmlDocument } from "@saldima/gnucash";
import { readBook } from "./book-io.ts";

interface CacheEntry {
  mtimeMs: number;
  size: number;
  document: GncXmlDocument;
  wasGzipped: boolean;
}

const cache = new Map<string, CacheEntry>();

function statOrNull(path: string): { mtimeMs: number; size: number } | null {
  try {
    const stat = statSync(path);
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return null;
  }
}

/**
 * Returns the book at `path`, reusing the last parsed copy when the file's
 * mtime and size still match what's cached -- an edit from another process
 * (desktop GnuCash, another MCP session) always changes at least one of
 * those, so it's never missed. Only ever used as a *read* source: callers
 * that mutate the returned document must go through `updateCache`/
 * `invalidateCache` below, never hand this instance to a dry-run write.
 */
export function readBookCached(path: string): {
  document: GncXmlDocument;
  wasGzipped: boolean;
} {
  const stat = statOrNull(path);
  const cached = cache.get(path);
  if (stat && cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return { document: cached.document, wasGzipped: cached.wasGzipped };
  }
  const fresh = readBook(path);
  if (stat) cache.set(path, { ...stat, ...fresh });
  return fresh;
}

/**
 * Records the book state just written to disk (call this *after*
 * `writeBook` succeeds), so the next call -- read or write -- reuses it
 * instead of reparsing what was just serialized.
 */
export function updateCache(
  path: string,
  document: GncXmlDocument,
  wasGzipped: boolean,
): void {
  const stat = statOrNull(path);
  if (stat) cache.set(path, { ...stat, document, wasGzipped });
  else cache.delete(path);
}

/**
 * Drops any cached copy of `path`. Used when a write's mutation step throws
 * partway through: the cached document may have been left partially
 * mutated without ever being saved, so it must never be served again --
 * the next call simply reparses the untouched file from disk.
 */
export function invalidateCache(path: string): void {
  cache.delete(path);
}
