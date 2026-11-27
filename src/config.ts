// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

export interface BookConfigEntry {
  readonly id: string;
  readonly path: string;
  readonly label?: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function defaultConfigPath(): string {
  return resolve(homedir(), ".config", "saldima-mcp", "books.json");
}

/**
 * Reads the book registry from `SALDIMA_MCP_BOOKS` (a path to a JSON file)
 * or `~/.config/saldima-mcp/books.json` if unset. The file is read fresh on
 * every call rather than cached, so editing it takes effect without
 * restarting the server.
 */
export function loadBookConfig(): readonly BookConfigEntry[] {
  const path = process.env.SALDIMA_MCP_BOOKS ?? defaultConfigPath();
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    throw new ConfigError(
      `no book registry found at ${path}. Create it with a "books" array of ` +
        `{ "id", "path", "label"? } entries, or set SALDIMA_MCP_BOOKS to point ` +
        `at one.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new ConfigError(
      `${path} is not valid JSON: ${error instanceof Error ? error.message : error}`,
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as { books?: unknown }).books)
  ) {
    throw new ConfigError(`${path} must be a JSON object with a "books" array`);
  }

  const entries = (parsed as { books: unknown[] }).books.map((entry, index) => {
    if (
      typeof entry !== "object" ||
      entry === null ||
      typeof (entry as { id?: unknown }).id !== "string" ||
      typeof (entry as { path?: unknown }).path !== "string"
    ) {
      throw new ConfigError(`${path}: books[${index}] needs a string "id" and "path"`);
    }
    const record = entry as { id: string; path: string; label?: unknown };
    return {
      id: record.id,
      path: resolve(record.path),
      ...(typeof record.label === "string" ? { label: record.label } : {}),
    };
  });

  const ids = new Set<string>();
  for (const entry of entries) {
    if (ids.has(entry.id)) {
      throw new ConfigError(`${path}: duplicate book id "${entry.id}"`);
    }
    ids.add(entry.id);
  }

  return entries;
}

export function findBookConfig(
  entries: readonly BookConfigEntry[],
  bookId: string,
): BookConfigEntry {
  const entry = entries.find((candidate) => candidate.id === bookId);
  if (!entry) {
    const known = entries.map((candidate) => candidate.id).join(", ") || "(none)";
    throw new ConfigError(`unknown book_id "${bookId}". Known books: ${known}`);
  }
  return entry;
}
