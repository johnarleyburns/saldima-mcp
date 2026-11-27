// SPDX-License-Identifier: AGPL-3.0-only

import { GncXmlDocument, newGuid } from "@saldima/gnucash";
import { describe, expect, it } from "vitest";
import {
  accountPath,
  findAccountViews,
  listAccountViews,
  rootAccountGuid,
} from "../src/accounts.ts";
import { buildSampleBook, ROOT_GUID } from "./helpers.ts";

describe("listAccountViews", () => {
  it("excludes the structural ROOT account", () => {
    const document = buildSampleBook();
    const accounts = listAccountViews(document);
    expect(accounts.some((a) => a.type === "ROOT")).toBe(false);
    expect(accounts.map((a) => a.name).sort()).toEqual([
      "Checking",
      "Groceries",
      "Salary",
    ]);
  });

  it("reports a full path and currency for each account", () => {
    const document = buildSampleBook();
    const checking = listAccountViews(document).find((a) => a.name === "Checking");
    expect(checking?.path).toBe("Checking");
    expect(checking?.currency).toBe("USD");
  });
});

describe("findAccountViews", () => {
  it("matches by case-insensitive substring on name", () => {
    const document = buildSampleBook();
    const matches = findAccountViews(document, "check");
    expect(matches).toHaveLength(1);
    expect(matches[0]?.name).toBe("Checking");
  });

  it("returns nothing for a blank query", () => {
    const document = buildSampleBook();
    expect(findAccountViews(document, "   ")).toEqual([]);
  });

  it("returns nothing when nothing matches", () => {
    const document = buildSampleBook();
    expect(findAccountViews(document, "nonexistent")).toEqual([]);
  });
});

describe("accountPath", () => {
  it("joins parent names with ':' but omits the structural root", () => {
    const document = buildSampleBook();
    const checking = document.accounts().find((a) => a.name === "Checking");
    if (!checking) throw new Error("fixture missing Checking");
    const parent = document.createAccount(
      {
        name: "Savings",
        type: "BANK",
        parentGuid: checking.guid,
        commodity: { space: "ISO4217", id: "USD" },
      },
      newGuid(),
    );
    expect(accountPath(document, parent)).toBe("Checking:Savings");
  });
});

describe("rootAccountGuid", () => {
  it("finds the book's ROOT account", () => {
    const document = buildSampleBook();
    expect(rootAccountGuid(document)).toBe(ROOT_GUID);
  });

  it("throws if the book has no ROOT account at all", () => {
    const xml = `<?xml version="1.0" encoding="utf-8" ?>
<gnc-v2 xmlns:gnc="http://www.gnucash.org/XML/gnc" xmlns:book="http://www.gnucash.org/XML/book">
<gnc:book version="2.0.0">
<book:id type="guid">${"c".repeat(32)}</book:id>
</gnc:book>
</gnc-v2>`;
    const document = GncXmlDocument.parse(xml);
    expect(() => rootAccountGuid(document)).toThrow(/no root account/);
  });
});
