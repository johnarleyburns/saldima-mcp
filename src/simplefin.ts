// SPDX-License-Identifier: AGPL-3.0-only

/**
 * SimpleFIN protocol client (https://www.simplefin.org/protocol.html,
 * confirmed directly against SimpleFIN's own published spec this session,
 * not guessed and not just inferred from saldima-ios). This is the only
 * network-calling code in saldima-mcp -- every other tool is 100%
 * local-file-only.
 *
 * Security: a SimpleFIN access URL embeds permanent, Basic-Auth-style
 * credentials for a real bank connection. Nothing in this file may ever
 * place the raw access URL, or the credentials extracted from it, into a
 * thrown error's message: every error constructed here uses a fixed,
 * hand-written string plus only verified-safe details (an HTTP status
 * code). In particular, Node's own `fetch` throws a `TypeError` whose
 * *message* embeds the full URL, credentials included, if ever handed a
 * URL with non-empty userinfo -- confirmed directly against this Node
 * runtime this session -- so credentials are always stripped into a
 * manual `Authorization` header (mirroring saldima-ios's own
 * `authorizedRequest`, for the same reason: `URLSession`/`fetch` neither
 * one sends embedded Basic-Auth credentials on their own) before any URL
 * ever reaches `fetch`.
 */

export class SimplefinError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimplefinError";
  }
}

export interface SimplefinTransaction {
  readonly id: string;
  readonly description: string;
  /** Signed decimal string; positive is a deposit (matches GnuCash's own signed-split convention). */
  readonly amount: string;
  /** Unix seconds; `0` means still pending. */
  readonly posted: number;
  /** `tx.pending === true` or `posted === 0` -- either signal means "not yet settled". */
  readonly pending: boolean;
  readonly transactedAt: number | null;
}

export interface SimplefinAccount {
  readonly id: string;
  readonly name: string;
  readonly currency: string | null;
  readonly balance: string;
  readonly balanceDate: number | null;
  readonly availableBalance: string | null;
  readonly transactions: readonly SimplefinTransaction[];
}

export interface SimplefinAccountsResponse {
  readonly accounts: readonly SimplefinAccount[];
  /** Human-readable messages from the response's `errlist`, if any (e.g. one connection needing re-auth). */
  readonly errors: readonly string[];
}

/**
 * Decodes a SimpleFIN setup token (base64 of a claim URL) into the claim
 * URL, per the protocol spec and confirmed against saldima-ios's own
 * `decodeSimplefinSetupToken`. Throws `SimplefinError` for anything that
 * isn't a well-formed http(s) URL with a host, never a generic decode
 * error, so a bad token always gets a clear, safe-to-display message.
 */
export function decodeSimplefinSetupToken(setupToken: string): URL {
  const trimmed = setupToken.trim();
  if (!trimmed) throw new SimplefinError("setup_token is empty");
  if (!/^[A-Za-z0-9+/]+=*$/.test(trimmed)) {
    throw new SimplefinError("setup_token is not valid base64");
  }
  const decoded = Buffer.from(trimmed, "base64").toString("utf8");
  let url: URL;
  try {
    url = new URL(decoded);
  } catch {
    throw new SimplefinError("setup_token does not decode to a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SimplefinError("setup_token's decoded URL must be http(s)");
  }
  if (!url.hostname) {
    throw new SimplefinError("setup_token's decoded URL has no host");
  }
  return url;
}

/**
 * Exchanges a one-time SimpleFIN setup token for a permanent access URL:
 * `POST`, no body, to the token's decoded claim URL; the response body
 * (plain text, not JSON) is the access URL. A setup token only works
 * once -- a second claim attempt gets a 403, SimpleFIN's own signal that
 * the token either never existed or was already used (possibly by
 * someone else, in which case the access it granted should be
 * considered compromised).
 */
export async function claimSetupToken(setupToken: string): Promise<string> {
  const claimUrl = decodeSimplefinSetupToken(setupToken);

  let response: Response;
  try {
    response = await fetch(claimUrl, { method: "POST" });
  } catch {
    throw new SimplefinError("network request to claim the setup token failed");
  }

  if (!response.ok) {
    throw new SimplefinError(
      `could not claim setup_token (SimpleFIN returned HTTP ${response.status}); it may ` +
        "already have been used -- setup tokens only work once, and if this one really is " +
        "unused, treat the access it granted as compromised",
    );
  }

  let body: string;
  try {
    body = (await response.text()).trim();
  } catch {
    throw new SimplefinError("could not read SimpleFIN's claim response");
  }

  // `body` is the access URL -- never place it in a thrown message.
  let accessUrl: URL;
  try {
    accessUrl = new URL(body);
  } catch {
    throw new SimplefinError("SimpleFIN's claim response was not a valid URL");
  }
  if (!accessUrl.hostname) {
    throw new SimplefinError("SimpleFIN's claim response was not a valid access URL");
  }
  return accessUrl.toString();
}

function safeDecode(component: string): string {
  try {
    return decodeURIComponent(component);
  } catch {
    return component;
  }
}

/**
 * Strips an access URL's embedded userinfo into a manual Basic
 * `Authorization` header, returning a credential-free URL safe to hand
 * to `fetch` (see the module doc comment for why this is mandatory, not
 * optional). Never throws, and never includes the credentials in a
 * returned value other than the header itself.
 */
function splitAccessUrl(accessUrl: URL): {
  url: URL;
  authorizationHeader: string | null;
} {
  const { username, password } = accessUrl;
  const url = new URL(accessUrl.toString());
  url.username = "";
  url.password = "";
  if (!username && !password) return { url, authorizationHeader: null };
  const credentials = `${safeDecode(username)}:${safeDecode(password)}`;
  const authorizationHeader = `Basic ${Buffer.from(credentials, "utf8").toString("base64")}`;
  return { url, authorizationHeader };
}

export interface FetchSimplefinAccountsOptions {
  /** Only these SimpleFIN account ids; omit for every linked account. */
  readonly accountIds?: readonly string[];
  /** Unix seconds; only transactions on or after this. */
  readonly startDate?: number;
  /** Unix seconds; only transactions strictly before this (SimpleFIN's own semantics). */
  readonly endDate?: number;
  /** Include pending transactions (excluded by default by SimpleFIN itself). */
  readonly pending?: boolean;
  /** Omit transaction data entirely -- just accounts and balances. */
  readonly balancesOnly?: boolean;
}

/**
 * Calls `GET {accessUrl}/accounts?version=2&...` -- SimpleFIN's own
 * endpoint for both account balances and (nested per account, not a
 * separate call) transactions. Never includes `accessUrl` or anything
 * derived from its credentials in a thrown error.
 */
export async function fetchSimplefinAccounts(
  accessUrl: string,
  options: FetchSimplefinAccountsOptions = {},
): Promise<SimplefinAccountsResponse> {
  let parsedAccessUrl: URL;
  try {
    parsedAccessUrl = new URL(accessUrl);
  } catch {
    throw new SimplefinError("the configured SimpleFIN access URL is not a valid URL");
  }

  const { url, authorizationHeader } = splitAccessUrl(parsedAccessUrl);
  const basePath = url.pathname.endsWith("/")
    ? url.pathname.slice(0, -1)
    : url.pathname;
  url.pathname = `${basePath}/accounts`;
  url.search = "";
  url.searchParams.set("version", "2");
  if (options.startDate !== undefined) {
    url.searchParams.set("start-date", String(options.startDate));
  }
  if (options.endDate !== undefined) {
    url.searchParams.set("end-date", String(options.endDate));
  }
  if (options.pending) url.searchParams.set("pending", "1");
  if (options.balancesOnly) url.searchParams.set("balances-only", "1");
  for (const accountId of options.accountIds ?? []) {
    url.searchParams.append("account", accountId);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: authorizationHeader ? { Authorization: authorizationHeader } : {},
    });
  } catch {
    throw new SimplefinError("network request to SimpleFIN failed");
  }

  if (response.status === 403) {
    throw new SimplefinError(
      "SimpleFIN rejected these credentials (HTTP 403) -- the access URL may have been " +
        "revoked or expired; run link_simplefin_account again with a new setup token",
    );
  }
  if (response.status === 402) {
    throw new SimplefinError(
      "SimpleFIN returned HTTP 402 (Payment required); check the linked account's status " +
        "with your SimpleFIN provider",
    );
  }
  if (response.status === 429) {
    throw new SimplefinError(
      "SimpleFIN rate-limited this request (HTTP 429); wait before retrying",
    );
  }
  if (!response.ok) {
    throw new SimplefinError(`SimpleFIN returned HTTP ${response.status}`);
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new SimplefinError("SimpleFIN's /accounts response was not valid JSON");
  }
  return parseAccountsResponse(json);
}

function parseAccountsResponse(json: unknown): SimplefinAccountsResponse {
  if (
    typeof json !== "object" ||
    json === null ||
    !Array.isArray((json as { accounts?: unknown }).accounts)
  ) {
    throw new SimplefinError("SimpleFIN's /accounts response had no accounts array");
  }
  const raw = json as { accounts: unknown[]; errlist?: unknown };

  const accounts = raw.accounts.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new SimplefinError(
        `SimpleFIN's /accounts response: accounts[${index}] is malformed`,
      );
    }
    const account = entry as Record<string, unknown>;
    if (
      typeof account.id !== "string" ||
      typeof account.name !== "string" ||
      typeof account.balance !== "string"
    ) {
      throw new SimplefinError(
        `SimpleFIN's /accounts response: accounts[${index}] is missing id/name/balance`,
      );
    }
    const transactions = Array.isArray(account.transactions)
      ? account.transactions.map((transaction, txIndex) =>
          parseTransaction(transaction, index, txIndex),
        )
      : [];
    return {
      id: account.id,
      name: account.name,
      currency: typeof account.currency === "string" ? account.currency : null,
      balance: account.balance,
      balanceDate:
        typeof account["balance-date"] === "number" ? account["balance-date"] : null,
      availableBalance:
        typeof account["available-balance"] === "string"
          ? account["available-balance"]
          : null,
      transactions,
    };
  });

  const errors = Array.isArray(raw.errlist)
    ? raw.errlist
        .map((entry) =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { msg?: unknown }).msg === "string"
            ? (entry as { msg: string }).msg
            : null,
        )
        .filter((message): message is string => message !== null)
    : [];

  return { accounts, errors };
}

function parseTransaction(
  transaction: unknown,
  accountIndex: number,
  txIndex: number,
): SimplefinTransaction {
  if (typeof transaction !== "object" || transaction === null) {
    throw new SimplefinError(
      `SimpleFIN's /accounts response: accounts[${accountIndex}].transactions[${txIndex}] is malformed`,
    );
  }
  const tx = transaction as Record<string, unknown>;
  if (
    typeof tx.id !== "string" ||
    typeof tx.amount !== "string" ||
    typeof tx.posted !== "number"
  ) {
    throw new SimplefinError(
      `SimpleFIN's /accounts response: accounts[${accountIndex}].transactions[${txIndex}] ` +
        "is missing id/amount/posted",
    );
  }
  return {
    id: tx.id,
    description: typeof tx.description === "string" ? tx.description : "",
    amount: tx.amount,
    posted: tx.posted,
    pending: tx.pending === true || tx.posted === 0,
    transactedAt: typeof tx.transacted_at === "number" ? tx.transacted_at : null,
  };
}
