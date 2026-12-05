// SPDX-License-Identifier: AGPL-3.0-only

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";

export interface BookConfigEntry {
  readonly id: string;
  readonly path: string;
  readonly label?: string;
  /**
   * A SimpleFIN access URL (embeds permanent Basic-Auth-style credentials
   * for a real bank connection -- see `simplefin.ts`), set by
   * `link_simplefin_account`. Stored here rather than a second config
   * mechanism, per this repo's existing book-registry shape -- and, like
   * every other credential this local, single-user, stdio server holds,
   * unencrypted on disk. Never logged or echoed by any tool.
   */
  readonly simplefinAccessUrl?: string;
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
 * The book registry's own path: `SALDIMA_MCP_BOOKS` if set, else
 * `~/.config/saldima-mcp/books.json`. Every function in this module that
 * reads or writes the registry resolves it through here, so there is one
 * place that knows the override variable's name -- and so a tool that
 * needs to place something "alongside" the registry (a new book file; see
 * `create_book`) can resolve the exact same directory.
 */
export function bookRegistryPath(): string {
  return process.env.SALDIMA_MCP_BOOKS ?? defaultConfigPath();
}

/**
 * Reads the book registry from `SALDIMA_MCP_BOOKS` (a path to a JSON file)
 * or `~/.config/saldima-mcp/books.json` if unset. The file is read fresh on
 * every call rather than cached, so editing it takes effect without
 * restarting the server.
 */
export function loadBookConfig(): readonly BookConfigEntry[] {
  const path = bookRegistryPath();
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
    const record = entry as {
      id: string;
      path: string;
      label?: unknown;
      simplefinAccessUrl?: unknown;
    };
    return {
      id: record.id,
      path: resolve(record.path),
      ...(typeof record.label === "string" ? { label: record.label } : {}),
      ...(typeof record.simplefinAccessUrl === "string"
        ? { simplefinAccessUrl: record.simplefinAccessUrl }
        : {}),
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

/**
 * Sets (or, with `accessUrl: null`, clears) one book's SimpleFIN access
 * URL in the registry file, preserving every other entry and field
 * untouched. Reads and rewrites the raw file directly (not through
 * `loadBookConfig`'s parsed/resolved shape) so this never has to
 * reconstruct fields it doesn't otherwise touch. The access URL itself
 * never appears in any error this throws.
 */
export function saveSimplefinAccessUrl(bookId: string, accessUrl: string | null): void {
  const path = bookRegistryPath();
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    throw new ConfigError(`no book registry found at ${path}`);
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

  const books = (parsed as { books: Array<Record<string, unknown>> }).books;
  const entry = books.find(
    (candidate) => typeof candidate.id === "string" && candidate.id === bookId,
  );
  if (!entry) {
    const known = books
      .map((candidate) => (typeof candidate.id === "string" ? candidate.id : "?"))
      .join(", ");
    throw new ConfigError(
      `unknown book_id "${bookId}". Known books: ${known || "(none)"}`,
    );
  }

  if (accessUrl === null) delete entry.simplefinAccessUrl;
  else entry.simplefinAccessUrl = accessUrl;

  writeFileSync(path, `${JSON.stringify(parsed, null, 2)}\n`);
}

/**
 * Appends one new `{ id, path, label }` entry to the book registry --
 * read-modify-write, preserving every existing entry and field untouched,
 * the same convention `saveSimplefinAccessUrl` uses. If this is the very
 * first book (the registry file doesn't exist yet), it's created fresh
 * with just this one entry rather than requiring a human to hand-write an
 * empty `{ "books": [] }` first. Throws `ConfigError` if `entry.id` already
 * exists -- this never silently overwrites or renames around a collision.
 */
export function appendBookConfigEntry(entry: {
  readonly id: string;
  readonly path: string;
  readonly label: string;
}): void {
  const path = bookRegistryPath();
  let raw: string | null;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error;
    raw = null;
  }

  let parsed: unknown;
  if (raw === null) {
    parsed = { books: [] };
  } else {
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new ConfigError(
        `${path} is not valid JSON: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as { books?: unknown }).books)
  ) {
    throw new ConfigError(`${path} must be a JSON object with a "books" array`);
  }

  const books = (parsed as { books: Array<Record<string, unknown>> }).books;
  if (books.some((candidate) => candidate.id === entry.id)) {
    throw new ConfigError(`${path}: a book with id "${entry.id}" already exists`);
  }

  books.push({ id: entry.id, path: entry.path, label: entry.label });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(parsed, null, 2)}\n`);
}
