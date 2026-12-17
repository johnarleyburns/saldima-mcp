# CLAUDE.md — Saldima MCP (`johnarleyburns/saldima-mcp`)

An [MCP](https://modelcontextprotocol.io) stdio server over local GnuCash-
compatible `.gnucash` files, so an MCP client (Claude Code, Claude Desktop,
opencode) can read and categorize bank/credit-card statements, answer
questions about a book, and help build tax summaries. See `README.md` for
the user-facing setup and tool list.

This repo is a sibling of `johnarleyburns/saldima` (the hosted web app) and
depends on its pure accounting engine, `@saldima/gnucash`
(`packages/gnucash`), as a git dependency -- not published to npm. Never
duplicate logic that already lives there (money arithmetic, XML parsing,
account/transaction CRUD); add a thin tool wrapper instead, and if something
real is missing from the engine, add it there first in a `saldima` PR.

## Stack

- **Runtime:** plain Node.js (>=22), TypeScript, no bundler for `pnpm start`.
- **Protocol:** `@modelcontextprotocol/server` (the current v2 TS SDK),
  stdio transport only -- no network listener, no HTTP.
- **Engine:** `@saldima/gnucash`'s `GncXmlDocument` directly. The last
  parsed copy of each book is cached in memory (`book-cache.ts`), keyed by
  the file's mtime and size, so repeated tool calls in one session don't
  re-parse a book that hasn't changed. An edit from another process
  (desktop GnuCash, another MCP session) always changes at least one of
  those, so it's never missed -- the cache favours staying correct over
  staying warm. A `dry_run` write always gets its own fresh, throwaway
  parse that never touches the cache, since not every write tool skips
  mutating in dry-run mode (only the final disk write), and a dry run must
  never be able to leave a stray mutation in a document other calls reuse.
  A real write's mutation step failing partway through drops the cache
  entirely rather than risk serving a document that was mutated but never
  saved.
- **Validation:** zod schemas per tool, matching the SDK's own convention.

## Repository layout

```
src/
  server.ts            registers every tool, stdio transport, entry point
  config.ts            reads the book registry (SALDIMA_MCP_BOOKS or default path)
  book-io.ts           gzip-aware read/write of a .gnucash file
  accounts.ts           account path/lookup helpers
  transactions.ts       transaction search/view helpers
  reports.ts            trial balance / balance sheet / income statement
  create-transaction.ts validate + build + post a new transaction
  money-view.ts          commodity fraction lookup for formatting
  tool-types.ts          shared ToolDefinition/ToolResult types
  tools/                 one file per MCP tool, thin wrappers over the above
scripts/                 check-spdx, license-scan (same convention as saldima)
```

## Design rules specific to this repo

- **Every tool takes a `book_id`** (from `list_books`) and nothing else
  identifies which book to touch. Never default to "the first configured
  book" -- ask the config, fail loudly if the id is unknown.
- **Write tools take an optional `dry_run`** (default `false`): run the
  same validation and in-memory mutation, but skip the final
  `writeBook`/serialize-to-disk step, and tell the caller what would have
  happened. Never add a write tool without this.
- **Never guess at an ambiguous account.** `find_account` exists so an
  assistant can resolve a vague reference ("checking", "groceries") by
  asking the user to pick, rather than a tool silently matching the wrong
  one. Tool error messages should be specific enough for an assistant to
  retry correctly without re-reading the source.
- **No elicitation.** The MCP spec's server-initiated mid-call clarification
  ("elicitation") isn't reliably supported across clients yet; rely on
  ordinary chat instead -- a tool should return a clear error or an
  unambiguous read-only result, and let the assistant ask the user in its
  own turn before retrying a write.
- Tools never throw past their own handler. Catch everything and return
  `{ content: [...], isError: true }` (see `with-book.ts`) so a bad call
  never kills the stdio connection.

## Money and data invariants

Same engine, same rules as `saldima`: money is a `bigint` numerator/
denominator pair via `@saldima/gnucash`'s `Money`, never a JS `number`.
Transactions balance to zero in their own currency. GUIDs come from
`newGuid()`, never invented inline.

## Gates (all required before merge)

1. `pnpm typecheck && pnpm lint && pnpm build && pnpm test:coverage`.
2. `pnpm check:spdx` and `pnpm check:licenses`.
3. A completion audit against the issue with no gaps.

## License and dependencies

- Repo license: **AGPL-3.0-only**. Sole copyright retained by
  `johnarleyburns` through `CLA.md`.
- SPDX header on every file authored here (see `saldima`'s own convention);
  `LICENSE`, `NOTICE`, `CLA.md`, `package.json` are exempt.
- Dependencies must be MIT, BSD, Apache-2.0, ISC, 0BSD or CC0 -- except
  `@saldima/gnucash` itself, which is AGPL-3.0-only but first-party (same
  owner, consumed as source via a git dependency, not linked as a
  third-party library); `scripts/license-scan.mjs` exempts it explicitly.
- Never add analytics or telemetry. This server only ever talks to the
  local filesystem and its MCP client over stdio.

## Git and GitHub workflow

Same as `saldima`: one task, one small branch, one PR, squash merge, never
push to `main`, use `gh` for every GitHub action,
`gh pr merge <n> --auto --squash --delete-branch` once checks are green.

## Hard limits for agents

1. **Deployment authority is delegated.** An agent may deploy, publish to
   npm, and touch secrets/environments/rulesets — but only on the owner's
   explicit, in-conversation instruction, not on its own initiative. Say
   what you're about to touch before touching it; the normal branch+PR flow
   still applies to everything that isn't the publish/release step itself.
   The owner can revoke this delegation at any time.
2. Never add a GPL/AGPL third-party dependency (the `@saldima/gnucash`
   exemption above is the one deliberate, documented exception).
3. Never commit a real `.gnucash` file, `books.json`, or any customer/
   personal financial data. Use synthetic fixtures only.
4. Never guess a missing decision; stop and ask, or note it in the PR.
