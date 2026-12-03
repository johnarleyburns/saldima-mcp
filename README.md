# Saldima MCP

An [MCP](https://modelcontextprotocol.io) server over local GnuCash-compatible
`.gnucash` files (plain or gzip-compressed XML, the format written by desktop
GnuCash and by [Saldima](https://github.com/johnarleyburns/saldima)). It lets
an MCP client -- Claude Code, Claude Desktop, opencode, etc. -- read and write
your books directly: categorize a bank statement, answer questions about your
accounts, help build out a tax summary.

This is a local, stdio-transport server. It never talks to a network; it only
reads and writes the book files you point it at.

## Setup

1. Create a book registry, by default at `~/.config/saldima-mcp/books.json`
   (override with the `SALDIMA_MCP_BOOKS` environment variable):

   ```json
   {
     "books": [
       { "id": "personal", "path": "/home/alice/books/personal.gnucash", "label": "Personal" }
     ]
   }
   ```

2. Point your MCP client at this server over stdio, e.g. in Claude Code's
   `~/.claude.json` (or an equivalent opencode/Claude Desktop config):

   ```json
   {
     "mcpServers": {
       "saldima": {
         "command": "npx",
         "args": ["-y", "saldima-mcp"]
       }
     }
   }
   ```

   or, from a local checkout: `"command": "node", "args": ["/path/to/saldima-mcp/dist/server.js"]`.

3. Ask your assistant to list your books, look up accounts, or post a
   transaction. A write tool like `create_transaction` accepts `dry_run: true`
   to preview without saving -- ask your assistant to try a dry run first if
   you want to see the effect before it's written to disk.

## Tools

| Tool                                | Purpose                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------- |
| `list_books`                        | List configured books and basic stats.                                  |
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

Every tool takes a `book_id` (see `list_books`). Write tools take an optional
`dry_run` flag.

## Importing and reconciling a statement

This server does no PDF/OCR/parsing of its own -- your MCP client already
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
