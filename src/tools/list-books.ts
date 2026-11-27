// SPDX-License-Identifier: AGPL-3.0-only

import { readBook } from "../book-io.ts";
import { loadBookConfig } from "../config.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { errorResult, textResult } from "../with-book.ts";

export const listBooksTool: ToolDefinition<Record<string, never>> = {
  name: "list_books",
  description:
    "List the books this server is configured to read and write, with basic stats. Call this first to find a book's book_id.",
  inputSchema: {},
  handler: async () => {
    try {
      const entries = loadBookConfig();
      const books = entries.map((entry) => {
        try {
          const { document } = readBook(entry.path);
          return {
            book_id: entry.id,
            label: entry.label ?? entry.id,
            path: entry.path,
            accounts: document.accounts().filter((a) => a.type !== "ROOT").length,
            transactions: document.transactions().length,
          };
        } catch (error) {
          return {
            book_id: entry.id,
            label: entry.label ?? entry.id,
            path: entry.path,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      });
      return textResult({ books });
    } catch (error) {
      return errorResult(error);
    }
  },
};
