# Saldima MCP

An [MCP](https://modelcontextprotocol.io) server over local GnuCash-compatible
`.gnucash` files (plain or gzip-compressed XML, the format written by desktop
GnuCash and by [Saldima](https://github.com/johnarleyburns/saldima)). It lets
an MCP client -- Claude Code, Claude Desktop, opencode, etc. -- read and write
your books directly: categorize a bank statement, answer questions about your
accounts, help build out a tax summary.

This is a local, stdio-transport server. Almost every tool only reads and
writes the book files you point it at -- the one exception is live SimpleFIN
bank-account linking (see below), which makes outbound HTTPS calls to your
linked bank's SimpleFIN bridge and nowhere else.

## Setup

1. Create a book registry, by default at `~/.config/saldima-mcp/books.json`
   (override with the `SALDIMA_MCP_BOOKS` environment variable), pointing
   at an existing `.gnucash` file you already have:

   ```json
   {
     "books": [
       { "id": "personal", "path": "/home/alice/books/personal.gnucash", "label": "Personal" }
     ]
   }
   ```

   Starting from scratch instead? Skip this step and just ask your
   assistant to create a book (see below) -- `create_book` will set up
   this file for you.

2. This package is not published to npm -- run it from a local checkout
   (clone this repo, `pnpm install && pnpm build`). Point your MCP client
   at the built server over stdio. Requires Node.js >= 22.

   In Claude Code's `~/.claude.json`:

   ```json
   {
     "mcpServers": {
       "saldima": {
         "command": "node",
         "args": ["/path/to/saldima-mcp/dist/server.js"]
       }
     }
   }
   ```

   In Claude Desktop's config (`~/Library/Application Support/Claude/claude_desktop_config.json`
   on macOS, `%APPDATA%\Claude\claude_desktop_config.json` on Windows,
   `~/.config/Claude/claude_desktop_config.json` on Linux), or opencode's
   config, use the same `command`/`args` shape under that tool's own
   `mcpServers` key.

3. Ask your assistant to list your books, look up accounts, or post a
   transaction. A write tool like `create_transaction` accepts `dry_run: true`
   to preview without saving -- ask your assistant to try a dry run first if
   you want to see the effect before it's written to disk.

## Tools

| Tool                                | Purpose                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------- |
| `list_books`                        | List configured books and basic stats.                                  |
| `create_book`                       | Create a new book from a starter template and register it (see below).  |
| `list_accounts`                     | List a book's accounts with full paths.                                 |
| `find_account`                      | Fuzzy-find an account by name/path/code substring.                      |
| `search_transactions`               | Search transactions by text, account or date range.                     |
| `get_account_balance`               | One account's cumulative balance, optionally as of a date.              |
| `trial_balance`                     | Trial balance report.                                                   |
| `balance_sheet`                     | Balance sheet as of a date.                                             |
| `income_statement`                  | Revenue/expenses over a date range.                                     |
| `create_account`                    | Add a new account to the chart of accounts.                             |
| `create_transaction`                | Post a transaction (splits must balance to zero).                       |
| `reconcile_split`                   | Set a split's reconcile state.                                          |
| `create_statement`                  | Record a statement's period and beginning/ending balance on an account. |
| `list_statements`                   | List recorded statements, optionally filtered to one account.           |
| `get_statement`                     | One recorded statement by id.                                           |
| `import_transaction`                | Post a transaction (like `create_transaction`) tagged to a statement.   |
| `import_ofx`                        | Parse a local OFX/QFX file, posting one transaction per usable row.     |
| `import_qif`                        | Parse a local QIF file, posting one transaction per usable record.      |
| `complete_statement_reconciliation` | Reconcile every transaction tagged to a statement once balances match.  |
| `list_scheduled_transactions`       | List recurring/scheduled transactions and their template splits.        |
| `create_scheduled_transaction`      | Create a recurring transaction (full recurrence rules).                 |
| `check_due_scheduled_transactions`  | "Check on open": auto-posts due instances, returns the rest for review. |
| `approve_scheduled_instance`        | Post a due instance that needed manual approval.                        |
| `skip_scheduled_instance`           | Skip a due instance without posting (permanent -- no postpone).         |
| `list_budgets`                      | List budgets.                                                           |
| `create_budget`                     | Create a budget (a recurrence plus a number of periods).                |
| `get_budget`                        | A budget's periods, per-account budgeted amounts and live actuals.      |
| `set_budget_amount`                 | Set or clear one account's budgeted amount for one period.              |
| `list_prices`                       | List the price database (manual exchange rates / security prices).      |
| `create_price`                      | Add a manual price.                                                     |
| `convert_money`                     | Convert an amount between commodities using the nearest price.          |
| `link_simplefin_account`            | Exchange a SimpleFIN setup token for a permanent access URL.            |
| `list_simplefin_accounts`           | List accounts available under a book's linked SimpleFIN access URL.     |
| `import_simplefin_transactions`     | Fetch and post a linked account's transactions in a date range.         |

Every tool takes a `book_id` (see `list_books`). Write tools take an optional
`dry_run` flag.

## Importing and reconciling a statement

This server does no PDF/OCR extraction of its own -- your MCP client already
reads the statement you gave it in the chat, so it only needs tools for the
already-extracted values:

1. `create_statement` records the statement's period and beginning/ending
   balance against an account.
2. `import_transaction` posts each line of the statement (same validation as
   `create_transaction`) and tags it under that statement.
3. `complete_statement_reconciliation` checks the account's live balance as
   of the statement's `period_end` against its recorded ending balance;
   if (and only if) they match exactly, it marks every split of every
   transaction imported under that statement reconciled and marks the
   statement itself done. A mismatch returns the difference and changes
   nothing -- never a partial reconciliation.

`trial_balance`/`balance_sheet`/`income_statement` already cover generating
financial statements; no separate tool was needed for that.

## Importing an OFX/QIF file

OFX and QIF are structured, well-defined file formats, unlike a PDF/receipt
statement -- so unlike the workflow above, `import_ofx`/`import_qif` do the
real parsing themselves (a hand-rolled parser; see "Known limitations"
below) rather than relying on the MCP client to extract values first. Give
either tool a local `path`, the `account_id` the statement belongs to, and a
`default_account_id`, and it posts one balanced two-split transaction per
usable row/record: one split on `account_id`, the other on
`default_account_id`.

- **Account matching.** An OFX/QIF file only ever describes one account's
  side of each transaction. `saldima-ios`'s own importer (`ImportPlan.swift`)
  resolves the other side per-row from a category-to-account mapping the
  user builds interactively, with an explicit fallback "default" account for
  anything unmapped. This server has no interactive UI to build that mapping
  in, so v1 skips it entirely: `default_account_id` is a required parameter,
  and every row's counter-split goes there unconditionally. QIF `L`
  (category) and `S`/`$` (split) lines are read just enough to not be
  mistaken for a parse error, but their content is never used. Point
  `default_account_id` at an "Imbalance"/"Uncategorized" account and
  re-split rows afterward with `create_transaction` if you want per-category
  accounts.
- **Duplicate detection.** Ported from `saldima-ios`'s
  `ImportDuplicates.swift`: a row is flagged as a likely duplicate if
  `account_id` already has a posted split with the same amount dated within
  3 days. Likely duplicates are reported in the result (`possible_duplicate:
  true`) but, unlike the iOS app's per-row include/exclude picker, not
  posted by default -- pass `include_duplicates: true` to post them anyway.
- **Unparsable lines.** Any row/record this server can't read (bad date, bad
  amount, zero amount) is reported in the result's `parse_warnings`, never
  silently dropped. A file with zero usable rows is rejected outright.
- **Known limitations (v1).** No automatic category-to-account mapping (see
  above). No `CURDEF`/currency-tag parsing -- pass `currency` explicitly if
  the book's default currency isn't right. Not tied into
  `create_statement`/`complete_statement_reconciliation`; it posts directly.

## Linking a live bank account (SimpleFIN)

[SimpleFIN](https://www.simplefin.org) is a read-only, user-authorized bridge
between your bank and apps like this one. This server never has its own
SimpleFIN credentials -- you generate a one-time setup token yourself from
your SimpleFIN bridge (e.g. https://bridge.simplefin.org) or your bank's own
SimpleFIN server, and hand it to `link_simplefin_account`.

1. `link_simplefin_account` exchanges that setup token for a permanent
   **access URL** (SimpleFIN's own long-lived credential, Basic-Auth-style)
   and stores it against the book in your registry file. The token only
   works once -- claiming it again (by you or anyone else) fails, which is
   SimpleFIN's own signal to treat that access as possibly compromised.
2. `list_simplefin_accounts` shows the accounts available under that access
   URL, with balances, so you can find the `simplefin_account_id` to import
   from.
3. `import_simplefin_transactions` fetches one account's transactions for a
   date range and posts each non-pending, not-already-imported one as a
   two-split transaction -- one side is the `account_id` you give it (your
   GnuCash account for that bank account), the other is a `counter_account_id`
   you also give it (e.g. an "Uncategorized" or "Imbalance" placeholder,
   since this tool never guesses a category per transaction); recategorize
   afterward the same way you would any other transaction. Re-running the
   same range later never double-imports: every posted transaction is tagged
   with its SimpleFIN transaction id, so a later sync skips it by that
   stable id rather than guessing from amount and date.

**Security note:** an access URL is a real, permanent bank credential. This
server stores it in the same plain, unencrypted `books.json` registry file as
everything else -- consistent with how this local, single-user, stdio server
already treats every other setting (there's no secret storage layer here at
all), but worth knowing plainly: unlike `saldima-ios`, which keeps the same
kind of access URL in the OS Keychain, a copy of this file is enough to read
your bank's data until you revoke it. Treat `books.json` the way you'd treat
any file with a password in it, and revoke a setup token's access directly
with your SimpleFIN provider if a book's `books.json` is ever exposed.
Nothing about an access URL or its embedded credentials is ever written to
this server's own logs or included in any tool's output, including error
messages.

## Creating a new book

`create_book` creates a brand-new GnuCash file seeded with a starter chart
of accounts and registers it in `books.json` so its returned `book_id` is
immediately usable with every other tool:

1. It derives a filesystem/registry-safe id from the name you give it
   (lowercased, non-alphanumeric runs collapsed to `-`), writes the new
   `.gnucash` file next to your `books.json`, and appends a
   `{ id, path, label }` entry -- every existing entry is left untouched.
   A name whose id already exists errors clearly rather than silently
   overwriting that book's file.
2. `currency` is optional and defaults to `USD`; pass any ISO 4217 code.
3. `template` is optional and picks the starter chart of accounts, from
   the same shared registry the hosted web app's own book-creation flow
   offers: `personal`, `small-business`, `insurance-agency`,
   `property-rental`, `airbnb-host`, `dropshipper`, `tax-preparer`,
   `freelancer`, `restaurant`, `contractor`, `retail-storefront`,
   `professional-services`. Defaults to `personal` (everyday household
   accounts) if omitted, matching the web app's own fallback.
4. `dry_run: true` previews the `book_id`/`path`/`template` it would
   create without writing anything.

**There is deliberately no `delete_book` tool.** Given what deleting a
book's financial records actually costs someone if it goes wrong, book
deletion is never exposed over MCP, on this server or the hosted web app's
own MCP tools -- if you want a book gone, delete its `.gnucash` file and
its `books.json` entry yourself.

## Scope

This server wraps `@saldima/gnucash`'s `GncXmlDocument`, the same engine
[Saldima](https://github.com/johnarleyburns/saldima) uses to read and write
real GnuCash XML books. Invoices/bills have no dedicated tool yet -- they
read through fine if already in the file, just nothing to create/edit them
with here. Report/transaction-entry currency conversion (as opposed to the
`convert_money` utility tool above) is also not wired in yet, matching the
same scope note on the web app's own price-database feature.

## License

AGPL-3.0-only. See `LICENSE` and `NOTICE`.
