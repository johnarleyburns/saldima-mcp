// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { SimplefinTransaction } from "../src/simplefin.ts";
import {
  inclusiveEndDateToSimplefinEndDate,
  negateDecimal,
  planSimplefinImport,
  postedDateUtc,
  unixSecondsAtUtcMidnight,
} from "../src/simplefin-import.ts";

function tx(overrides: Partial<SimplefinTransaction>): SimplefinTransaction {
  return {
    id: "TXN-1",
    description: "Coffee",
    amount: "-4.50",
    posted: 1700000000,
    pending: false,
    transactedAt: null,
    ...overrides,
  };
}

describe("unixSecondsAtUtcMidnight", () => {
  it("converts a date to UTC midnight in unix seconds", () => {
    expect(unixSecondsAtUtcMidnight("2026-01-01")).toBe(
      Math.floor(Date.UTC(2026, 0, 1) / 1000),
    );
  });

  it("throws on a malformed date", () => {
    expect(() => unixSecondsAtUtcMidnight("01/01/2026")).toThrow(RangeError);
    expect(() => unixSecondsAtUtcMidnight("2026-13-40")).toThrow(RangeError);
  });
});

describe("inclusiveEndDateToSimplefinEndDate", () => {
  it("adds one day, converting this server's inclusive end_date to SimpleFIN's exclusive end-date", () => {
    expect(inclusiveEndDateToSimplefinEndDate("2026-01-31")).toBe(
      unixSecondsAtUtcMidnight("2026-02-01"),
    );
  });
});

describe("postedDateUtc", () => {
  it("renders a unix-seconds timestamp as a UTC calendar day", () => {
    expect(postedDateUtc(Date.UTC(2026, 2, 15, 23, 59) / 1000)).toBe("2026-03-15");
  });

  it("stays on the UTC day even near a local-time boundary", () => {
    // 2026-03-15T00:00:30Z -- any non-UTC local timezone would still read this as the 15th.
    expect(postedDateUtc(Date.UTC(2026, 2, 15, 0, 0, 30) / 1000)).toBe("2026-03-15");
  });
});

describe("negateDecimal", () => {
  it("flips a negative to positive and back", () => {
    expect(negateDecimal("-4.50")).toBe("4.50");
    expect(negateDecimal("4.50")).toBe("-4.50");
  });

  it("handles an explicit plus sign", () => {
    expect(negateDecimal("+4.50")).toBe("-4.50");
  });
});

describe("planSimplefinImport", () => {
  it("buckets pending, already-imported and fresh transactions", () => {
    const transactions = [
      tx({ id: "TXN-pending", posted: 0, pending: true }),
      tx({ id: "TXN-explicit-pending", pending: true }),
      tx({ id: "TXN-dup" }),
      tx({ id: "TXN-fresh" }),
    ];
    const plan = planSimplefinImport(transactions, new Set(["TXN-dup"]));
    expect(plan.skippedPending).toBe(2);
    expect(plan.skippedDuplicate).toBe(1);
    expect(plan.toImport.map((entry) => entry.transaction.id)).toEqual(["TXN-fresh"]);
  });

  it("imports nothing from an empty transaction list", () => {
    const plan = planSimplefinImport([], new Set());
    expect(plan.toImport).toEqual([]);
    expect(plan.skippedPending).toBe(0);
    expect(plan.skippedDuplicate).toBe(0);
  });
});
