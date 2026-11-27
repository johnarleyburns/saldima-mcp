// SPDX-License-Identifier: AGPL-3.0-only

import type { GncXmlDocument } from "@saldima/gnucash";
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

/** Read-only tools: loads the named book fresh, runs `fn`, and never writes anything back. */
export async function withBook(
  bookId: string,
  fn: (document: GncXmlDocument) => unknown,
): Promise<ToolResult> {
  try {
    const entry = findBookConfig(loadBookConfig(), bookId);
    const { document } = readBook(entry.path);
    return textResult(fn(document));
  } catch (error) {
    return errorResult(error);
  }
}

/**
 * Write tools: loads the named book fresh, runs `fn` against the in-memory
 * document, and -- unless `dryRun` -- serializes and saves it back to disk
 * (preserving its original gzip-or-plain encoding) before returning `fn`'s
 * result alongside the `dry_run` flag that was actually applied.
 */
export async function withBookWrite(
  bookId: string,
  dryRun: boolean,
  fn: (document: GncXmlDocument) => Record<string, unknown>,
): Promise<ToolResult> {
  try {
    const entry = findBookConfig(loadBookConfig(), bookId);
    const { document, wasGzipped } = readBook(entry.path);
    const result = fn(document);
    if (!dryRun) writeBook(entry.path, document, wasGzipped);
    return textResult({ dry_run: dryRun, ...result });
  } catch (error) {
    return errorResult(error);
  }
}
