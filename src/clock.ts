// SPDX-License-Identifier: AGPL-3.0-only

/** `YYYY-MM-DD`, in UTC. This repo's only "clock" -- no shared Clock abstraction, unlike `saldima`'s Ports. */
export function today(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(
    now.getUTCDate(),
  ).padStart(2, "0")}`;
}

/** A full ISO 8601 timestamp, for fields like `XmlStatement.createdAt`/`reconciledAt`. */
export function nowIso(): string {
  return new Date().toISOString();
}
