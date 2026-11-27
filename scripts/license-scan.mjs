#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";

const ALLOWED = new Set([
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC0-1.0",
  "ISC",
  "MIT",
  "Unlicense",
]);

/**
 * `@saldima/gnucash` is our own sibling package (same copyright owner,
 * `johnarleyburns/saldima`), consumed as a git dependency -- not a
 * third-party dependency the AGPL/GPL exclusion is meant to catch.
 */
const EXEMPT_PACKAGES = new Set(["@saldima/gnucash"]);

/**
 * Fail closed: every named license in the expression must be allowlisted,
 * even in an `OR` branch.
 * @param {string} expression
 */
export function isAllowedLicense(expression) {
  if (typeof expression !== "string" || expression.trim() === "") return false;
  const cleaned = expression.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned
    .split(/\s+(?:AND|OR)\s+/i)
    .map((part) => part.replace(/\s+WITH\s+.*$/i, "").trim())
    .filter(Boolean)
    .every((token) => ALLOWED.has(token));
}

/** @param {unknown} data */
function collectLicenses(data) {
  /** @type {Array<{ name: string, license: string }>} */
  const packages = [];
  /** @param {unknown} value @param {string} [name] */
  const walk = (value, name) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, name);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = /** @type {Record<string, unknown>} */ (value);
    const recordName =
      typeof record.name === "string" ? record.name : (name ?? "unknown");
    if (typeof record.license === "string") {
      packages.push({ name: recordName, license: record.license });
    }
    for (const [key, child] of Object.entries(record)) {
      if (key === "license") continue;
      walk(child, recordName);
    }
  };
  walk(data);
  return packages;
}

function main() {
  let parsed;
  try {
    const output = execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], {
      encoding: "utf8",
    });
    parsed = JSON.parse(output);
  } catch (error) {
    console.error("license-scan: failed to run `pnpm licenses list`");
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
    return;
  }

  const packages = collectLicenses(parsed).filter(
    (pkg) => !EXEMPT_PACKAGES.has(pkg.name),
  );
  const disallowed = packages.filter((pkg) => !isAllowedLicense(pkg.license));

  if (disallowed.length > 0) {
    console.error("Disallowed dependency license(s):");
    for (const pkg of disallowed) console.error(`  ${pkg.name}: ${pkg.license}`);
    process.exit(1);
  }

  console.log(`license-scan: ${packages.length} production dependency license(s) ok.`);
}

main();
