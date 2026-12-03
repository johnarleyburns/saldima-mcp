// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  claimSetupToken,
  decodeSimplefinSetupToken,
  fetchSimplefinAccounts,
  SimplefinError,
} from "../src/simplefin.ts";

function setupToken(claimUrl: string): string {
  return Buffer.from(claimUrl, "utf8").toString("base64");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("decodeSimplefinSetupToken", () => {
  it("decodes a base64 claim URL", () => {
    const token = setupToken("https://bridge.simplefin.org/simplefin/claim/abc123");
    const url = decodeSimplefinSetupToken(token);
    expect(url.toString()).toBe("https://bridge.simplefin.org/simplefin/claim/abc123");
  });

  it("rejects an empty token", () => {
    expect(() => decodeSimplefinSetupToken("")).toThrow(SimplefinError);
    expect(() => decodeSimplefinSetupToken("   ")).toThrow(/empty/);
  });

  it("rejects non-base64 input", () => {
    expect(() => decodeSimplefinSetupToken("not base64!!")).toThrow(/base64/);
  });

  it("rejects base64 that doesn't decode to a URL", () => {
    const token = Buffer.from("not a url", "utf8").toString("base64");
    expect(() => decodeSimplefinSetupToken(token)).toThrow(/valid URL/);
  });

  it("rejects a non-http(s) scheme", () => {
    const token = Buffer.from("mailto:someone@example.com", "utf8").toString("base64");
    expect(() => decodeSimplefinSetupToken(token)).toThrow(/http\(s\)/);
  });
});

describe("claimSetupToken", () => {
  it("POSTs to the decoded claim URL with no body and returns the access URL", async () => {
    const claimUrl = "https://bridge.simplefin.org/simplefin/claim/abc123";
    const accessUrl = "https://demo-user:demo-pass@bridge.simplefin.org/simplefin";
    const fetchMock = vi.fn(async (url: URL | string, init?: RequestInit) => {
      expect(url.toString()).toBe(claimUrl);
      expect(init?.method).toBe("POST");
      expect(init?.body).toBeUndefined();
      return new Response(`${accessUrl}\n`, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await claimSetupToken(setupToken(claimUrl));
    expect(result).toBe(accessUrl);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws without leaking anything on a non-2xx (already-used token)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 403 })),
    );
    await expect(
      claimSetupToken(setupToken("https://bridge.simplefin.org/claim/x")),
    ).rejects.toThrow(/403/);
  });

  it("throws when the response body isn't a valid URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not a url", { status: 200 })),
    );
    await expect(
      claimSetupToken(setupToken("https://bridge.simplefin.org/claim/x")),
    ).rejects.toThrow(SimplefinError);
  });

  it("wraps a raw network failure in a safe message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed: ECONNREFUSED");
      }),
    );
    await expect(
      claimSetupToken(setupToken("https://bridge.simplefin.org/claim/x")),
    ).rejects.toThrow(/network request/);
  });

  it("never lets the access URL or its credentials leak into a thrown error's message", async () => {
    // Simulates the real failure mode confirmed directly against Node this
    // session: `fetch` throws a TypeError whose own *message* embeds the
    // full URL, credentials included, when ever handed one with userinfo.
    const secret = "s3cr3t-claim-leak-marker";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError(
          `Request cannot be constructed from a URL that includes credentials: ` +
            `https://leaked-user:${secret}@bridge.simplefin.org/claim/x`,
        );
      }),
    );
    try {
      await claimSetupToken(setupToken("https://bridge.simplefin.org/claim/x"));
      expect.unreachable("claimSetupToken should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(SimplefinError);
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain(secret);
      expect(message).not.toContain("leaked-user");
    }
  });
});

describe("fetchSimplefinAccounts", () => {
  const accessUrl = "https://demo-user:demo-pass@bridge.simplefin.org/simplefin";

  it("strips credentials from the URL and sends them as a Basic Authorization header", async () => {
    const fetchMock = vi.fn(async (url: URL | string, _init?: RequestInit) => {
      const requested = new URL(url.toString());
      expect(requested.username).toBe("");
      expect(requested.password).toBe("");
      expect(requested.pathname).toBe("/simplefin/accounts");
      expect(requested.searchParams.get("version")).toBe("2");
      return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await fetchSimplefinAccounts(accessUrl);
    const call = fetchMock.mock.calls[0];
    if (!call) throw new Error("fetch was not called");
    const headers = call[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from("demo-user:demo-pass", "utf8").toString("base64")}`,
    );
  });

  it("handles a trailing slash on the access URL's path", async () => {
    const fetchMock = vi.fn(async (url: URL | string) => {
      expect(new URL(url.toString()).pathname).toBe("/simplefin/accounts");
      return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await fetchSimplefinAccounts(`${accessUrl}/`);
  });

  it("sends start-date/end-date/pending/balances-only/account query params", async () => {
    const fetchMock = vi.fn(async (url: URL | string) => {
      const q = new URL(url.toString()).searchParams;
      expect(q.get("start-date")).toBe("1700000000");
      expect(q.get("end-date")).toBe("1700100000");
      expect(q.get("pending")).toBe("1");
      expect(q.get("balances-only")).toBe("1");
      expect(q.getAll("account")).toEqual(["ACT-1", "ACT-2"]);
      return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await fetchSimplefinAccounts(accessUrl, {
      startDate: 1700000000,
      endDate: 1700100000,
      pending: true,
      balancesOnly: true,
      accountIds: ["ACT-1", "ACT-2"],
    });
  });

  it("parses accounts and nested transactions into the documented shape", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              accounts: [
                {
                  id: "ACT-1",
                  name: "Checking",
                  currency: "USD",
                  balance: "1234.56",
                  "balance-date": 1700000000,
                  "available-balance": "1200.00",
                  transactions: [
                    {
                      id: "TXN-1",
                      description: "Coffee Shop",
                      amount: "-4.50",
                      posted: 1700000000,
                    },
                    {
                      id: "TXN-2",
                      description: "Pending charge",
                      amount: "-10.00",
                      posted: 0,
                    },
                    {
                      id: "TXN-3",
                      description: "Explicit pending",
                      amount: "-1.00",
                      posted: 1700000001,
                      pending: true,
                    },
                  ],
                },
              ],
              errlist: [{ code: "con-001", msg: "needs re-auth" }],
            }),
            { status: 200 },
          ),
      ),
    );

    const result = await fetchSimplefinAccounts(accessUrl);
    expect(result.accounts).toHaveLength(1);
    const account = result.accounts[0];
    expect(account).toMatchObject({
      id: "ACT-1",
      name: "Checking",
      currency: "USD",
      balance: "1234.56",
      balanceDate: 1700000000,
      availableBalance: "1200.00",
    });
    expect(account?.transactions).toHaveLength(3);
    expect(account?.transactions[0]).toMatchObject({ id: "TXN-1", pending: false });
    expect(account?.transactions[1]).toMatchObject({ id: "TXN-2", pending: true });
    expect(account?.transactions[2]).toMatchObject({ id: "TXN-3", pending: true });
    expect(result.errors).toEqual(["needs re-auth"]);
  });

  it("reports an empty account list without error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response(JSON.stringify({ accounts: [] }), { status: 200 }),
      ),
    );
    const result = await fetchSimplefinAccounts(accessUrl);
    expect(result.accounts).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it("maps a 403 to a clear revoked/expired message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 403 })),
    );
    await expect(fetchSimplefinAccounts(accessUrl)).rejects.toThrow(/revoked|expired/);
  });

  it("maps a 402 to a clear message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 402 })),
    );
    await expect(fetchSimplefinAccounts(accessUrl)).rejects.toThrow(/402/);
  });

  it("maps a 429 to a clear rate-limit message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 429 })),
    );
    await expect(fetchSimplefinAccounts(accessUrl)).rejects.toThrow(/rate-limited/);
  });

  it("surfaces any other non-2xx status generically", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 500 })),
    );
    await expect(fetchSimplefinAccounts(accessUrl)).rejects.toThrow(/500/);
  });

  it("throws a clear error on malformed JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not json", { status: 200 })),
    );
    await expect(fetchSimplefinAccounts(accessUrl)).rejects.toThrow(SimplefinError);
  });

  it("throws a clear error when the response has no accounts array", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ oops: true }), { status: 200 })),
    );
    await expect(fetchSimplefinAccounts(accessUrl)).rejects.toThrow(/accounts array/);
  });

  it("wraps a raw network failure in a safe message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    await expect(fetchSimplefinAccounts(accessUrl)).rejects.toThrow(/network request/);
  });

  it("never lets the access URL or its credentials leak into a thrown error's message", async () => {
    const secret = "s3cr3t-accounts-leak-marker";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError(
          `Request cannot be constructed from a URL that includes credentials: ` +
            `https://leaked-user:${secret}@bridge.simplefin.org/simplefin/accounts`,
        );
      }),
    );
    try {
      await fetchSimplefinAccounts(
        `https://leaked-user:${secret}@bridge.simplefin.org/simplefin`,
      );
      expect.unreachable("fetchSimplefinAccounts should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(SimplefinError);
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain(secret);
      expect(message).not.toContain("leaked-user");
    }
  });
});
