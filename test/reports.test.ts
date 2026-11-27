// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import {
  accountBalance,
  balanceSheet,
  incomeStatement,
  trialBalance,
} from "../src/reports.ts";
import { buildSampleBook } from "./helpers.ts";

describe("accountBalance", () => {
  it("sums all splits for an account", () => {
    const document = buildSampleBook();
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");
    const balance = accountBalance(document, checking.guid);
    expect(balance).toEqual({ num: 2420n, denom: 1n }); // 2500.00 - 80.00, reduced
  });

  it("respects an as-of date", () => {
    const document = buildSampleBook();
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");
    const balance = accountBalance(document, checking.guid, "2026-01-06");
    expect(balance).toEqual({ num: 2500n, denom: 1n }); // only the paycheck, reduced
  });
});

describe("trialBalance", () => {
  it("balances debits and credits and skips zero-balance accounts", () => {
    const report = trialBalance(buildSampleBook());
    expect(report.balanced).toBe(true);
    expect(report.rows).toHaveLength(3);
    expect(report.totalDebits).toBe(report.totalCredits);
  });
});

describe("balanceSheet", () => {
  it("balances assets against liabilities + equity + retained earnings", () => {
    const report = balanceSheet(buildSampleBook());
    expect(report.balanced).toBe(true);
    expect(report.assets).toBe("2420.00");
    expect(report.retainedEarnings).toBe("2420.00");
  });
});

describe("incomeStatement", () => {
  it("reports revenue and expenses for the full history with no period bound", () => {
    const report = incomeStatement(buildSampleBook());
    expect(report.revenue).toBe("2500.00");
    expect(report.expenses).toBe("80.00");
    expect(report.netIncome).toBe("2420.00");
  });

  it("restricts to a period", () => {
    const report = incomeStatement(buildSampleBook(), {
      from: "2026-01-09",
      to: "2026-01-31",
    });
    expect(report.revenue).toBe("0.00");
    expect(report.expenses).toBe("80.00");
  });
});
