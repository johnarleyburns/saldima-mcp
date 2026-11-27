// SPDX-License-Identifier: AGPL-3.0-only

import type { CallToolResult } from "@modelcontextprotocol/server";
import type { z } from "zod";

/** The SDK's own tool-result shape, used directly rather than a hand-rolled lookalike. */
export type ToolResult = CallToolResult;

// biome-ignore lint/suspicious/noExplicitAny: zod's own ZodRawShape constraint needs an unconstrained value type here.
export interface ToolDefinition<Schema extends z.ZodRawShape = any> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Schema;
  readonly handler: (args: z.infer<z.ZodObject<Schema>>) => Promise<ToolResult>;
}
