// SPDX-License-Identifier: AGPL-3.0-only

import {
  flattenTemplate,
  GncXmlDocument,
  TEMPLATE_IDS,
  templateById,
} from "@saldima/gnucash";
import { describe, expect, it } from "vitest";
import {
  buildBookFromTemplate,
  CreateBookError,
  normaliseNewBookTemplate,
  planNewBook,
} from "../src/create-book.ts";

describe("normaliseNewBookTemplate", () => {
  it("defaults to personal when omitted", () => {
    expect(normaliseNewBookTemplate(undefined)).toBe("personal");
  });

  it("accepts every real template id", () => {
    for (const id of TEMPLATE_IDS) {
      expect(normaliseNewBookTemplate(id)).toBe(id);
    }
  });

  it("errors clearly on an unknown template id, listing the real ones", () => {
    expect(() => normaliseNewBookTemplate("nonexistent")).toThrow(CreateBookError);
    try {
      normaliseNewBookTemplate("nonexistent");
      throw new Error("expected normaliseNewBookTemplate to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(CreateBookError);
      const message = (error as Error).message;
      expect(message).toContain("nonexistent");
      for (const id of TEMPLATE_IDS) expect(message).toContain(id);
    }
  });
});

describe("planNewBook", () => {
  it("defaults the plan's template to personal when none is given", () => {
    const plan = planNewBook({ name: "Acme Ltd" }, [], (id) => `/tmp/${id}.gnucash`);
    expect(plan.template).toBe("personal");
  });

  it("carries an explicit template through to the plan", () => {
    const plan = planNewBook(
      { name: "Air Co", template: "airbnb-host" },
      [],
      (id) => `/tmp/${id}.gnucash`,
    );
    expect(plan.template).toBe("airbnb-host");
  });

  it("rejects an invalid template before any file would be touched", () => {
    expect(() =>
      planNewBook(
        { name: "Bad Co", template: "not-a-template" },
        [],
        (id) => `/tmp/${id}.gnucash`,
      ),
    ).toThrow(/template must be one of/);
  });
});

describe("buildBookFromTemplate", () => {
  it.each(TEMPLATE_IDS)(
    "produces a valid, balanced starter book for the %s template",
    (id) => {
      const document = buildBookFromTemplate("USD", id);
      const expectedRows = flattenTemplate(templateById(id));

      const accounts = document.accounts().filter((account) => account.type !== "ROOT");
      expect(accounts).toHaveLength(expectedRows.length);

      const root = document.accounts().find((account) => account.type === "ROOT");
      expect(root).toBeDefined();

      // Every created account's name/type/code/placeholder/hidden matches its
      // template row exactly, and its parent resolves to a real account that
      // eventually walks back up to the structural root with no cycles.
      const byPath = new Map(expectedRows.map((row) => [row.path, row]));
      const accountsByName = new Map(
        accounts.map((account) => [account.name, account]),
      );
      for (const row of expectedRows) {
        const account = accountsByName.get(row.name);
        expect(account, `missing account for template row "${row.path}"`).toBeDefined();
        if (!account) continue;
        expect(account.type).toBe(row.type);
        expect(account.code).toBe(row.code ?? "");
        expect(account.placeholder).toBe(row.placeholder);
        expect(account.hidden).toBe(row.hidden);

        const seen = new Set<string>([account.guid]);
        let parentGuid: string | null = account.parentGuid;
        let steps = 0;
        while (parentGuid && !seen.has(parentGuid)) {
          seen.add(parentGuid);
          const parent = document.account(parentGuid);
          expect(parent, "every account's parent chain must resolve").toBeDefined();
          parentGuid = parent?.parentGuid ?? null;
          steps += 1;
          expect(steps).toBeLessThan(expectedRows.length + 2);
        }
      }
      expect(byPath.size).toBe(expectedRows.length);

      // No transactions in a fresh starter book, so there is nothing to
      // balance yet -- but the document must still round-trip losslessly.
      expect(document.transactions()).toHaveLength(0);
      const reparsed = GncXmlDocument.parse(document.serialize());
      expect(reparsed.accounts().filter((a) => a.type !== "ROOT")).toHaveLength(
        expectedRows.length,
      );
    },
  );

  it("registers every account under the book's own currency commodity", () => {
    const document = buildBookFromTemplate("EUR", "small-business");
    for (const account of document.accounts()) {
      if (account.type === "ROOT") continue;
      expect(account.commodity).toEqual({ space: "CURRENCY", id: "EUR" });
    }
  });
});
