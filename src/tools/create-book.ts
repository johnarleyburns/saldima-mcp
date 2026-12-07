// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { TEMPLATE_IDS } from "@saldima/gnucash";
import { z } from "zod";
import { writeBook } from "../book-io.ts";
import { appendBookConfigEntry, bookRegistryPath, loadBookConfig } from "../config.ts";
import { buildBookFromTemplate, planNewBook } from "../create-book.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { errorResult, textResult } from "../with-book.ts";

const schema = {
  name: z
    .string()
    .min(1)
    .describe('The new book\'s display name/label, e.g. "Acme Ltd".'),
  currency: z
    .string()
    .optional()
    .describe('ISO 4217 code for the book\'s default commodity; defaults to "USD".'),
  template: z
    .enum(TEMPLATE_IDS)
    .optional()
    .describe(
      "Starter chart-of-accounts template, the same registry the hosted web app's " +
        'book-creation flow offers. Defaults to "personal" (everyday household ' +
        "accounts) if omitted -- matching the web app's own fallback.",
    ),
  dry_run: z
    .boolean()
    .optional()
    .describe(
      "If true, validate and preview the book_id/path/template that would be " +
        "created, writing nothing. Default false.",
    ),
};

export const createBookTool: ToolDefinition<typeof schema> = {
  name: "create_book",
  description:
    "Create a brand-new GnuCash book seeded with a starter chart of accounts from " +
    `one of the shared templates (${TEMPLATE_IDS.join(", ")}; defaults to "personal" ` +
    "if template is omitted) and register it in this server's local book registry, " +
    "so its id is immediately usable as book_id in every other tool. There is deliberately " +
    "no delete_book tool: removing a book's data is never exposed over MCP.",
  inputSchema: schema,
  handler: async (args) => {
    try {
      const registryPath = bookRegistryPath();
      const existing = existsSync(registryPath) ? loadBookConfig() : [];
      const plan = planNewBook(args, existing, (id) =>
        join(dirname(registryPath), `${id}.gnucash`),
      );

      if (existsSync(plan.path)) {
        throw new Error(
          `refusing to overwrite the existing file at ${plan.path} -- choose a ` +
            "different name",
        );
      }

      if (args.dry_run) {
        return textResult({
          dry_run: true,
          book_id: plan.id,
          path: plan.path,
          label: plan.label,
          currency: plan.currency,
          template: plan.template,
        });
      }

      const document = buildBookFromTemplate(plan.currency, plan.template);
      mkdirSync(dirname(plan.path), { recursive: true });
      writeBook(plan.path, document, false);
      appendBookConfigEntry({ id: plan.id, path: plan.path, label: plan.label });

      return textResult({
        dry_run: false,
        book_id: plan.id,
        path: plan.path,
        label: plan.label,
        currency: plan.currency,
        template: plan.template,
      });
    } catch (error) {
      return errorResult(error);
    }
  },
};
