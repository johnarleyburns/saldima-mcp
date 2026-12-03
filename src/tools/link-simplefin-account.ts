// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { findBookConfig, loadBookConfig, saveSimplefinAccessUrl } from "../config.ts";
import { claimSetupToken, decodeSimplefinSetupToken } from "../simplefin.ts";
import type { ToolDefinition } from "../tool-types.ts";
import { errorResult, textResult } from "../with-book.ts";

const schema = {
  book_id: z.string().describe("Which configured book to link (see list_books)."),
  setup_token: z
    .string()
    .min(1)
    .describe(
      "A one-time SimpleFIN setup token from SimpleFIN's own bridge UI (e.g. " +
        "https://bridge.simplefin.org) or your bank's own SimpleFIN server -- you generate " +
        "this yourself; this server never has SimpleFIN credentials of its own. It is " +
        "exchanged here for a permanent access URL stored against this book. The token only " +
        "works once -- claiming it a second time (by anyone) fails.",
    ),
  dry_run: z
    .boolean()
    .optional()
    .describe(
      "If true, only checks that setup_token decodes to a well-formed claim URL -- it never " +
        "actually claims it over the network, since a real claim would consume the one-time " +
        "token for real and this preview must not have that side effect. Default false.",
    ),
};

export const linkSimplefinAccountTool: ToolDefinition<typeof schema> = {
  name: "link_simplefin_account",
  description:
    "Exchanges a SimpleFIN setup token (obtained by the user themselves from SimpleFIN's " +
    "bridge UI) for a permanent access URL, and stores it against this book so " +
    "list_simplefin_accounts and import_simplefin_transactions can use it. The access URL " +
    "and the credentials it embeds are never included in this or any other tool's output.",
  inputSchema: schema,
  handler: async (args) => {
    try {
      findBookConfig(loadBookConfig(), args.book_id);
      if (args.dry_run) {
        decodeSimplefinSetupToken(args.setup_token);
        return textResult({ dry_run: true, book_id: args.book_id, would_claim: true });
      }
      const accessUrl = await claimSetupToken(args.setup_token);
      saveSimplefinAccessUrl(args.book_id, accessUrl);
      return textResult({ dry_run: false, book_id: args.book_id, linked: true });
    } catch (error) {
      return errorResult(error);
    }
  },
};
