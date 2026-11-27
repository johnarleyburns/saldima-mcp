#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only

import { chmodSync } from "node:fs";
import * as esbuild from "esbuild";

await esbuild.build({
  entryPoints: ["src/server.ts"],
  outfile: "dist/server.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // `@saldima/gnucash` ships raw TypeScript with no build step of its own
  // (it's consumed directly by its sibling repo's own tooling), so it must
  // be bundled here too -- Node's native type-stripping refuses to run on
  // anything under node_modules. The two real published packages have
  // their own compiled JS and stay external so Node resolves them normally.
  external: [
    "@modelcontextprotocol/server",
    "@modelcontextprotocol/server/*",
    "zod",
    "zod/*",
  ],
});

chmodSync("dist/server.js", 0o755);
console.log("build: dist/server.js");
