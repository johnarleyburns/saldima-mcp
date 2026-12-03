// SPDX-License-Identifier: AGPL-3.0-only

import { money } from "@saldima/gnucash";
import { describe, expect, it } from "vitest";
import { type ExistingEntry, isLikelyDuplicate } from "../src/import-duplicates.ts";

// Mirrors saldima-ios's `ImportDuplicatesTests.swift` for the ported algorithm.
describe("isLikelyDuplicate", () => {
  const existing: readonly ExistingEntry[] = [
    { date: "2024-01-10", amount: money(1000n, 100n) },
  ];

  it("flags the same amount within three days", () => {
    expect(isLikelyDuplicate("2024-01-13", money(10n, 1n), existing)).toBe(true);
  });

  it("does not flag a different amount, a distant date, or an opposite sign", () => {
    expect(isLikelyDuplicate("2024-01-13", money(1001n, 100n), existing)).toBe(false);
    expect(isLikelyDuplicate("2024-01-14", money(1000n, 100n), existing)).toBe(false);
    expect(isLikelyDuplicate("2024-01-10", money(-1000n, 100n), existing)).toBe(false);
  });

  it("ignores entries with unreadable dates", () => {
    expect(isLikelyDuplicate("not-a-date", money(1000n, 100n), existing)).toBe(false);
    expect(
      isLikelyDuplicate("2024-01-10", money(1000n, 100n), [
        { date: "not-a-date", amount: money(1000n, 100n) },
      ]),
    ).toBe(false);
  });

  it("counts exactly three days away, but not four", () => {
    const anchor: readonly ExistingEntry[] = [
      { date: "2024-01-10", amount: money(500n, 100n) },
    ];
    expect(isLikelyDuplicate("2024-01-13", money(500n, 100n), anchor)).toBe(true);
    expect(isLikelyDuplicate("2024-01-07", money(500n, 100n), anchor)).toBe(true);
    expect(isLikelyDuplicate("2024-01-14", money(500n, 100n), anchor)).toBe(false);
    expect(isLikelyDuplicate("2024-01-06", money(500n, 100n), anchor)).toBe(false);
  });
});
