// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, findBookConfig, loadBookConfig } from "../src/config.ts";

describe("loadBookConfig", () => {
  const originalEnv = process.env.SALDIMA_MCP_BOOKS;

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.SALDIMA_MCP_BOOKS;
    else process.env.SALDIMA_MCP_BOOKS = originalEnv;
  });

  it("throws a clear error when the config file is missing", () => {
    process.env.SALDIMA_MCP_BOOKS = join(tmpdir(), "does-not-exist-saldima-mcp.json");
    expect(() => loadBookConfig()).toThrow(ConfigError);
  });

  it("throws when the file isn't valid JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-cfg-"));
    const path = join(dir, "books.json");
    writeFileSync(path, "not json");
    process.env.SALDIMA_MCP_BOOKS = path;
    expect(() => loadBookConfig()).toThrow(/not valid JSON/);
  });

  it("throws when there is no books array", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-cfg-"));
    const path = join(dir, "books.json");
    writeFileSync(path, JSON.stringify({ nope: true }));
    process.env.SALDIMA_MCP_BOOKS = path;
    expect(() => loadBookConfig()).toThrow(/"books" array/);
  });

  it("throws when an entry is missing id or path", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-cfg-"));
    const path = join(dir, "books.json");
    writeFileSync(path, JSON.stringify({ books: [{ id: "a" }] }));
    process.env.SALDIMA_MCP_BOOKS = path;
    expect(() => loadBookConfig()).toThrow(/needs a string "id" and "path"/);
  });

  it("throws on duplicate ids", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-cfg-"));
    const path = join(dir, "books.json");
    writeFileSync(
      path,
      JSON.stringify({
        books: [
          { id: "a", path: "/x" },
          { id: "a", path: "/y" },
        ],
      }),
    );
    process.env.SALDIMA_MCP_BOOKS = path;
    expect(() => loadBookConfig()).toThrow(/duplicate book id/);
  });

  it("resolves relative paths and carries an optional label", () => {
    const dir = mkdtempSync(join(tmpdir(), "saldima-mcp-cfg-"));
    const path = join(dir, "books.json");
    writeFileSync(
      path,
      JSON.stringify({ books: [{ id: "a", path: "./x.gnucash", label: "A" }] }),
    );
    process.env.SALDIMA_MCP_BOOKS = path;
    const entries = loadBookConfig();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.label).toBe("A");
    expect(entries[0]?.path.endsWith("x.gnucash")).toBe(true);
  });
});

describe("findBookConfig", () => {
  it("returns the matching entry", () => {
    const entries = [
      { id: "a", path: "/a" },
      { id: "b", path: "/b" },
    ];
    expect(findBookConfig(entries, "b")).toEqual({ id: "b", path: "/b" });
  });

  it("throws listing known ids when not found", () => {
    const entries = [{ id: "a", path: "/a" }];
    expect(() => findBookConfig(entries, "nope")).toThrow(/Known books: a/);
  });

  it('lists "(none)" when the registry is empty', () => {
    expect(() => findBookConfig([], "nope")).toThrow(/\(none\)/);
  });
});
