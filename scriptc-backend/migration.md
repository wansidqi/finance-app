# SQLite services in the mobile app

Source of truth: `mobile/local/db.ts` (DB file `finance-notifier.db`, `getDb()`, schema + migrations, `CURRENT_SCHEMA_VERSION`).
All paths below are relative to `mobile/`.

## Core

| Service | File | Tables |
|---|---|---|
| DB / schema / migrations | `local/db.ts` | all tables (`CREATE TABLE`, migration runner, `getDb`, `checkpointWal`, `closeDb`) |

## Domain services (`local/`)

| Service | File | Tables |
|---|---|---|
| Asset | `local/asset-service.ts` | `assets`, `asset_items`, `asset_allocations`, `asset_value_history`, `goal_sources` |
| Liability | `local/liability-service.ts` | `liabilities`, `payment_reminders` |
| Liability settlement | `local/liability-settlement.ts` | `liability_payments` |
| Liability matching | `local/liability-matching.ts` | `transactions` |
| Transaction | `local/transaction-service.ts` | `transactions` |
| Payment matching | `local/payment-matching.ts` | `transactions` |
| Recurring | `local/recurring-service.ts` | `recurring_transactions` |
| Goal | `local/goal-service.ts` | `goals`, `goal_sources` |
| Zakat | `local/zakat-service.ts` | `zakat_tracker` |
| Reminder | `local/reminder-service.ts` | `payment_reminders`, `liabilities` |
| Reminder notification settings | `local/reminder-notification-settings-service.ts` | `reminder_notification_settings` |
| Receipt | `local/receipt-service.ts` | `receipt_attachments` |
| Vault | `local/vault-service.ts` | `vault_documents` |
| Tax relief | `local/tax-relief-service.ts` | `tax_relief_caps`, `receipt_attachments`, `transactions` |
| LHDN relief sync | `local/lhdn-relief-sync-service.ts` | `lhdn_sync_state` |
| UI settings | `local/ui-settings-service.ts` | `ui_settings` |
| Backup (metadata/settings) | `local/backup-service.ts` | `backup_metadata`, `backup_settings` |

## Auto-capture (`local/`)

| Service | File | Tables |
|---|---|---|
| Capture account | `local/capture-account-service.ts` | `capture_account_rules`, `assets`, `asset_allocations`, `transactions` |
| Capture recorder | `local/capture-recorder.ts` | `transactions` |
| Pending transaction | `local/pending-transaction-service.ts` | `pending_transactions` |

## Nisab / Hijri / location (`local/`)

| Service | File | Tables |
|---|---|---|
| Nisab (BNM gold/silver cache) | `local/nisab.ts` | `nisab_cache` |
| Nisab state sync | `local/nisab-state-sync-service.ts` | `nisab_rates_cache` (also `nisab_state_rates`, defined in `db.ts`) |
| Nisab resolver | `local/nisab-resolver.ts` | `nisab_state_sync_state` |
| Hijri | `local/hijri.ts` | `hijri_cache` |
| State location | `local/state-location-service.ts` | `user_location` |

## Cross-cutting (`services/` and dev)

| Service | File | Notes |
|---|---|---|
| Backup / restore orchestration | `services/backup.ts` | uses `getDb`, `checkpointWal`, `closeDb`; copies/validates/replaces the whole DB file |
| Dev seed | `local/dev-seed.ts` | dev-only; writes `asset_value_history`, resets `sqlite_sequence` |

## Not DB-touching (pure logic in `local/`, no `getDb`)

`capture-classifier.ts`, `capture-parser.ts`, `commitment-payment.ts`, `dev-capture-samples.ts`, `nisab-static-fallback.ts`, `reminder-recurrence.ts`, `report.ts`.

## Also reads SQLite directly from UI

`components/asset/account-trend.tsx` calls `getDb` directly (bypasses the service layer).

## Tables with no dedicated service

`transactions_new` (temporary table used inside a migration in `db.ts`), `nisab_state_rates` (created in `db.ts`; no `local/*` file queries it by name).

---

> **Stack note:** the Hono/Drizzle/mysql2 references in the sections below are superseded by "Zero-framework rewrite for scriptc" at the end of this file. The nisab feature logic and endpoints are unchanged.

# Migrated from `backend-v2` (Cloudflare Workers + Hono) into `scriptc-backend` (Hono on `@hono/node-server` + Drizzle/MySQL)

`backend-v2` has a single feature, **nisab** (per-state zakat nisab: BNM reference + Gemini grounded search, cached, refreshed monthly). It is now ported to `src/features/nisab/`.

## File mapping

| backend-v2 | scriptc-backend | Change |
|---|---|---|
| `src/features/nisab/nisab.states.ts` | `src/features/nisab/nisab.states.ts` | none (imports without `.js`) |
| `.../nisab.bnm-reference.ts` | `.../nisab.bnm-reference.ts` | none |
| `.../nisab.gemini-client.ts` | `.../nisab.gemini-client.ts` | none (header comment only) |
| `.../nisab.model.ts` (KV) | `.../nisab.model.ts` (Drizzle/MySQL) | rewritten, see below |
| `.../nisab.service.ts` | `.../nisab.service.ts` | no `env`/`kv` params; reads `config`; adds `startNisabScheduler` |
| `.../nisab.controller.ts` | `.../nisab.controller.ts` | Hono `Context` kept; Workers `c.env` removed |
| `.../nisab.routes.ts` | `.../nisab.routes.ts` | Hono router kept (`new Hono()`, no `Bindings`) |
| `src/shared/admin-auth.ts` | `src/shared/middleware/admin-auth.ts` | Hono middleware kept; reads `config` instead of `c.env` |
| `src/shared/env.ts` (Env bindings) | `src/shared/config.ts` | `process.env` |
| `src/routes/index.ts` | `src/routes/index.ts` | `app.route("/api/zakat", ...)` -> `apiRouter.use("/zakat", nisabRouter)` |
| `src/index.ts` (`fetch` + `scheduled`) | `src/index.ts` | `serve()` from `@hono/node-server` + `startNisabScheduler()` |
| `test/.../nisab.gemini-client.test.ts` | `test/.../nisab.gemini-client.test.ts` | copied unchanged apart from imports (13 tests pass) |
| `wrangler.toml`, `.dev.vars.example` | `.env.example` | `GOOGLE_AI_API_KEY`, `ADMIN_REFRESH_SECRET`, `DATABASE_URL` |

## Endpoints (unchanged, so mobile's `EXPO_PUBLIC_API_URL` keeps working)

- `GET  /api/zakat/nisab-states` -> `{ states: NisabStateView[] }`, always 200 (empty array when nothing cached).
- `POST /api/zakat/nisab-states/refresh` -> requires `Authorization: Bearer $ADMIN_REFRESH_SECRET`; forces a refresh; 502 `{ran:false, reason}` on failure.

The nisab router is mounted at `/zakat` **before** the generic zakat CRUD router, otherwise `/nisab-states` would be captured by zakat's `/:id`.

## Storage: KV -> MySQL

| KV key | Replacement |
|---|---|
| `nisab:state:<key>` (JSON per state) | table `nisab_state_rates` (PK `state`, `zakat_agency`, `nisab_rm`, `gold_uruf_worn_grams`, `source_url`, `as_of`, `updated_at`); upsert via `ON DUPLICATE KEY UPDATE` |
| `nisab:meta:lastRefreshedMonth` | table `nisab_meta` (`key` PK, `value`), key `lastRefreshedMonth` |

- Semantics preserved: success overwrites a state's row, failure leaves rows untouched, reads never check staleness.
- `DECIMAL` columns come back from mysql2 as strings, so the model converts with `Number()`.
- The nisab feature therefore **now owns a model** (it was a model-less pass-through in the first scaffold).
- Global reference data: no `user_id` column.
- Not the same table as the mobile on-device `nisab_state_rates` / `nisab_rates_cache` / `nisab_cache` / `nisab_state_sync_state`; those stay local caches on the device.

## Scheduler: Cloudflare Cron -> in-process timer

backend-v2 used `[triggers] crons = ["0 3 1 * *"]` and `scheduled()`. Node has no Cron Trigger, so `startNisabScheduler()` runs `refreshNisabCache()` on startup and every 6 hours. The `isRefreshDueThisMonth` guard keeps this to one real Gemini call per month (also across multiple instances once a refresh has been recorded; two instances starting simultaneously in a cold month could both call Gemini once).

## Not ported / open items

- `nisab.model.test.ts` and `nisab.service.test.ts` (they test against a fake KV); need rewriting against MySQL (or a mocked `db`).
- No migration SQL generated yet: run `npm run db:generate` then `db:migrate` against a real MySQL.
- CORS: backend-v2 used `cors()` on `/api/*`; not added here (irrelevant for the React Native client, add `hono/cors` if a browser client appears).
- Behaviour against live MySQL/Gemini is untested; only type-check and the 13 pure-function tests were run.

## scriptc coverage history (`scriptc coverage src/index.ts`)

| Stack | Statements analyzed | Static | Notes |
|---|---|---|---|
| Express + mysql2 + Drizzle (first scaffold) | 428 | 28% | express/qs/side-channel chain refused; Drizzle `.limit()` chains flagged SC1090 |
| + nisab ported (still Express) | 533 | 40% | same blockers |
| **Hono + @hono/node-server 2.1.11 + mysql2 + Drizzle (current)** | 1447 | **75%** | 419 statements in the dynamic tier; 43 sites deferred to runtime |

Current state after replacing Express with Hono:
- `hono`, `@hono/node-server`, `drizzle-orm` now compile as **static**.
- Still refused: **`mysql2`** (needs `generate-function` -> `is-property`, whose shipped JS "looks minified"). A native binary needs a MySQL driver scriptc can compile.
- Remaining blockers in our own code: `new Hono()` ("constructing values other than classes declared in the program"), the Hono `.on` member type (SC2009), `apiRouter.route(...)` (SC1090), and Drizzle's `mysqlTable` (SC1090, "binding form with no lowering").
- `@hono/node-server` still has deferred sites (`Object.defineProperty`, `instanceof` on non-program classes, extending `GlobalRequest`), which would throw at runtime if reached.
- `npm run build` is therefore still not expected to produce a working native binary. Under Node the app runs normally.

## Build targets: Bun (primary) and scriptc (alternative)

The same TypeScript source (Hono + Drizzle + mysql2) builds three ways. No source changes were needed for Bun.

| Target | Command | Status |
|---|---|---|
| Node/tsc (type-check only) | `npm run typecheck` | passes |
| **Bun single binary** | `npm run build:bun` -> `dist/server-bun(.exe)` | **builds and runs** (verified: `/health` returns `{"ok":true}`) |
| Bun dev / run | `npm run dev:bun` / `npm run start:bun` | works |
| scriptc native | `npm run build` (`npm run coverage` to check) | alternative; blocked by `mysql2` (see coverage history), 75% static |

Notes on the Bun binary:
- `bun build --compile` bundles the Bun runtime and the app into one executable (~160 MB). It is self-contained, but it is **not** ahead-of-time native compilation like scriptc: the TypeScript is bundled, not lowered to machine code.
- Verified only: the binary builds, starts, serves `/health`, and the nisab scheduler runs. `GET /api/zakat/nisab-states` returned 500 because no MySQL was running (query to `nisab_meta` failed), so DB behaviour is still untested.
- scriptc is kept as an alternative target. If scriptc later compiles `mysql2` (or a replacement driver) the same source can switch back.

## Zero-framework rewrite for scriptc (goal: 100% static)

Decision: stay on scriptc and remove everything it cannot compile. Probes (each a tiny program, `scriptc coverage`):

| Probe | Result |
|---|---|
| `node:http` server | 100% static |
| `node:net` + `node:crypto` `createHash` | 100% static |
| `fetch` | 100% static |
| hand-written router on `node:http` (Map of handlers) | 100% static, and `scriptc build` links a 1.7 MB native exe |
| `node:sqlite` | refused (no SQLite engine in scriptc binaries) |
| `mysql2` | refused (`is-property` "looks minified"); `--npm-static=is-property` crashes scriptc ("Cannot delete property 'value' of #<Object>") |
| `mysql` (old package) | coverage ok (79%, 1318 sites deferred to runtime) |

Changes made:
- Removed `hono`, `@hono/node-server`, `drizzle-orm`, `drizzle-kit`, `mysql2`.
- `src/shared/http.ts`: own router (`Router.add/mount/handle`, `:param`, first match wins) and `startServer` on `node:http`.
- `src/shared/db.ts`: promise wrapper over the `mysql` package (`??` identifiers, `?` values).
- `src/shared/crud.ts`: generic scoped CRUD over a `TableDef { name, writable, ddl }`; unknown body keys are dropped.
- Models are now `TableDef`s with plain `CREATE TABLE IF NOT EXISTS` DDL (no Drizzle schema). `src/shared/migrate.ts` runs them at startup, replacing drizzle-kit. `src/shared/schema.ts` lists all tables.
- JSON API uses DB column names (snake_case) for the generic features; nisab keeps its camelCase wire format.
- Handlers are plain functions `(ctx) => Promise<Result>`; admin check is a wrapper `requireAdminSecret(handler)`.

## Own MySQL client (final step): 100% static, native binary verified

The `mysql` package compiled in coverage but could not link (`undefined symbol: scr_rl_ui_open`, a gap in scriptc's stream runtime), so it was replaced by a client written for this project:

- `src/shared/mysql/client.ts`: MySQL wire protocol over `node:net` + `node:crypto` (handshake, `mysql_native_password`, `caching_sha2_password` fast path, COM_QUERY text protocol, result sets, OK/ERR, auth switch) and a small connection pool (4 connections, waiters queue, closed connections are dropped).
- `src/shared/mysql/format.ts`: client-side parameter formatting (`?` values, `??` identifiers, object -> `a = 1, b = 2` for `SET ?`), backslash escaping. Connections force `utf8mb4` and strip `NO_BACKSLASH_ESCAPES` at connect time so that escaping is always correct.
- `src/shared/db.ts` now just wraps `MysqlPool`; `mysql` and `@types/mysql` are removed. **The project has zero runtime npm dependencies.**

Limits: no TLS, no prepared statements, no multi-statements, no packets >= 16 MB, and `caching_sha2_password` full authentication is unsupported (needs RSA/TLS), so use a `mysql_native_password` user or MariaDB. DECIMAL and date/time columns are returned as strings; integer types as numbers (BIGINT beyond 2^53 stays a string).

### Verification (this machine, throwaway `mariadb:11` container on port 3307)
| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm test` | 20 tests (13 Gemini client, 7 SQL formatting) always run |
| Integration test (`MYSQL_TEST_URL=mysql://root:testpw@127.0.0.1:3307/finance npm test`) | 5 more tests pass against MariaDB: round trip with types/unicode/emoji/quotes, injection stays data, server errors, 5000-row result + 6 concurrent queries on a 3-connection pool, wrong password rejected (error 1045) |
| `scriptc coverage src/index.ts --fail-on=blockers` | **exit 0, 863/863 statements static (100%)** (43 of them use the dynamic tier) |
| `scriptc build src/index.ts -o dist/server-scriptc` | **links; 3 MB native binary** (no `.exe` suffix on this build) |
| Running that native binary against MariaDB | startup migrations created every table; `/health`; `GET /api/zakat/nisab-states` -> `{"states":[]}`; asset create/list/get/patch/delete with quotes in the data; rows isolated per `x-user-id`; 400 on bad JSON/id; 404 on missing row; admin refresh 401 without the secret and `ran:false` (no Gemini key) with it; zakat CRUD still reachable behind nisab |

Not verified yet: the real Gemini/BNM refresh path in the native binary (needs `GOOGLE_AI_API_KEY`), the monthly scheduler across a month boundary, MySQL 8 (only MariaDB was tested), and the `caching_sha2_password` fast path.

Known gaps:
- A NOT NULL violation currently returns 500 (it is logged as `MySQL error 1364`); it should map to 400.
- Request bodies are not validated beyond "must be a JSON object" and the writable-column whitelist.
- Date columns expect `YYYY-MM-DD HH:MM:SS` strings; ISO strings with `T`/`Z` are not converted yet.

## Phase 1 of the real migration: on-device schemas ported, validated CRUD

Source of truth: `mobile/local/db.ts` (`SCHEMA`). Models are now column-exact; the generator is no longer a skeleton.

**Type mapping.** `INTEGER` → `INT`; `REAL` → `DOUBLE` (returns JS numbers, no DECIMAL strings); 0/1 flags → `TINYINT(1)` (API accepts `true/false/0/1`, returns `0/1` as the device does); `TEXT` → `VARCHAR(255)` for short fields, `TEXT` for notes/JSON; `BLOB` → `LONGBLOB` (base64 on the wire, omitted from list responses); `created_at`/`updated_at`/`occurred_at`/`recorded_at`/`paid_date` ISO strings → `DATETIME(3)`, converted at the API edge (date-only input becomes midnight UTC; non-UTC offsets are rejected). Date-like business fields (`next_due`, `last_paid_date`, `target_date`, `expiry_date`, …) stay verbatim strings so nothing is reinterpreted.

**Changes vs the device.** Every table gets `user_id VARCHAR(64) NOT NULL` (the device's `user_id INTEGER NULL` was never wired). Device `UNIQUE`s become per-user (`zakat_tracker(user_id, category)`, `tax_relief_caps(user_id, assessment_year, category_key)`, `pending_transactions(user_id, fingerprint)`, `capture_account_rules(user_id, source_app, account_hint)`, `goal_sources(goal_id, allocation_id)`). No foreign keys (the device enforces none). `id` is server-assigned.

**Tables ported (23), routes under `/api/<feature>`:**

| Feature | Tables (route) |
|---|---|
| assets | `assets` (`/`), `asset_allocations` (`/allocations`), `asset_items` (`/items`), `asset_value_history` (`/value-history`) |
| liabilities | `liabilities`, `liability_payments` (`/payments`) |
| transactions | `transactions` |
| recurring | `recurring_transactions` |
| goals | `goals`, `goal_sources` (`/sources`) |
| zakat | `zakat_tracker` |
| reminders | `payment_reminders`, `reminder_notification_settings` (`/notification-settings`, singleton GET/PUT) |
| receipts | `receipt_attachments` |
| vault | `vault_documents` |
| tax-relief | `tax_relief_caps` |
| capture | `pending_transactions`, `capture_account_rules` (`/rules`) |
| backup | `backup_metadata`, `backup_settings` (`/settings`, singleton GET/PUT) |
| ui-settings | `ui_settings` (singleton GET/PUT) |

**Deliberately not migrated (device-local caches/state):** `hijri_cache`, `nisab_cache`, `nisab_rates_cache`, `nisab_state_sync_state`, `user_location`, `lhdn_sync_state`. The device's `nisab_state_rates` is a client cache of the backend's own table of the same name, which already exists server-side.

**Validation (replaces the old TODOs).** Per-column kind checks → 400 (required missing, wrong type, string > 255, bad base64/timestamp, `null` on NOT NULL). MySQL 1062 → 409; 1048/1364/1406/1264/1265 → 400. This closes the earlier gaps "NOT NULL → 500" and "ISO `T`/`Z` not converted".

**Verified:** `tsc` clean; 30 tests (25 always-on + 5 new CRUD integration tests against MariaDB 11); `scriptc coverage --fail-on=blockers` 1093/1093 static (100%); native binary built and exercised over HTTP (defaults, unknown-key drop, 400/409, ISO round-trip, base64 blob round-trip, per-user isolation, singleton PUT, PATCH with `null`).

**Not done yet:**
1. Business logic in `mobile/local/*-service.ts`, still client-side: applying `applied_delta` to allocations on record, goal progress derivation, liability settlement/payment matching, recurring rollover, zakat haul logic, capture parsing/classification, tax-relief cap seeding. The API is storage-only today.
2. Data import/sync SQLite → MySQL: needs an id-remap strategy (asset_id / allocation_id / transaction_id references), idempotency and conflict rules. Undecided: local-first sync vs server-first.
3. Real auth (`x-user-id` is a placeholder) and cross-row ownership checks (an `asset_id` pointing at another user's asset is not verified).
4. Payloads ≥ 16 MB (client packet limit) for receipts/vault; MySQL 8 / `caching_sha2_password` untested.

## Phase 2a: business logic — accounts, allocations and the transaction ledger

Ported from `mobile/local/asset-service.ts` and `mobile/local/transaction-service.ts`. These two features are now **hand-written** (the generator `gen3.mjs` only emits their models); the other 11 features are still storage-only CRUD.

**Schema fix found while porting:** phase 1 missed columns the device added through later migrations. Added: `assets.sort_order`, `liability_payments.{transaction_id, balance_applied, closed, previous_fields}`, `payment_reminders.{notification_mode, notification_offsets_days, notification_hour, notification_minute}`. `CREATE TABLE IF NOT EXISTS` will not add them to a database created earlier, so there is still no server-side migration story; fine while no real database exists, needed before one does.

**New shared pieces:** `MysqlPool.transaction()` / `db.transaction(fn)` (START TRANSACTION … COMMIT, ROLLBACK on throw, one connection; `fn` gets a `q` function); `crud.*` accept an optional `q` so rows are written inside the same transaction; `shared/validate.ts` body readers (absent vs `null` distinguished for PATCH).

**Behaviour carried over exactly**
- An account holds allocations; the allocation carries value/category/flags. `GET /api/assets` returns accounts with `price` (is_mine lines), `allocation_count`, `not_mine_total`, `profit_percent`, `categories`.
- Validation: category ∈ CASH/GOLD/STOCK/CRYPTO, non-zero amount, non-negative quantity/cost, live-gold needs quantity > 0.
- Exactly one default line per account; deleting the default hands it to the oldest line. Value history records the effective total and skips no-op snapshots.
- Transactions: income raises the line, expense/transfer-From lowers it, transfer-To raises it. `applied_delta` / `to_applied_delta` store what was applied, so edit/delete reverse it exactly (including after the line was deleted, or moved to another line). Transfers store no category and need two different lines. Everything runs in one DB transaction.
- Extra routes: `PUT /assets/order`, `GET|POST /assets/allocations`, `POST /assets/allocations/move`, `PATCH|DELETE /assets/allocations/:id`, `POST /assets/allocations/:id/default`, `GET /assets/:id/allocations`, `GET /assets/:id/history`, `POST /assets/:id/total`.

**Deliberate differences from the device**
- *Live gold:* allocations flagged `use_live_gold_price` use their stored `amount`; the server has no gold-price feed, so the client keeps sending a refreshed amount. They are skipped by balance adjustments, as on the device.
- *Day ordering* of the transaction list uses the UTC day (the device uses the phone's local day).
- *Not settable via `POST /transactions`:* `liability_id`, `recurring_id`, `capture_*` — those belong to the Pay-now, recurring and capture flows. A transaction that already has a `liability_id` is read-only (409) until the liabilities slice lands, so a payment can never drift from its settlement.
- Bodies use JSON booleans for flags; responses return `0/1` (as the device stores them).

**Verified:** `tsc` clean; 37 tests (7 new ledger integration tests, MariaDB 11: create/default/history, validation 400/404, expense/edit/line-change/delete reversal, income, transfer, deleted-line edge case, move/set-total/default/delete-account, cross-user isolation); `scriptc coverage` 1381/1381 (100%) after rewriting three constructs scriptc could not compile (generic closure `pick`, `Awaited<T>` in a generic `transaction<T>`, optional-capture receiver); native binary exercised over HTTP (balance 100 → 70 → 55 → 100, history 100/70/55/100, 400 on same-line move).

**Next slices (in dependency order):** liabilities + reminders (Pay now, `settleLiability`/`unsettleLiability`, reminder recurrence/advance, `updateLiability` ↔ reminder pause/delete) → recurring (record/skip/rollover) → goals (derived progress from allocations) → zakat (haul, nisab, hijri) → tax-relief → capture (parser/classifier/recorder, account rules) → backup/receipts/vault specifics.

## Phase 2b: business logic — reminders, commitments (liabilities) and Pay now

Ported from `mobile/local/{reminder-service,reminder-recurrence,reminder-notification-settings-service,liability-service,liability-settlement,commitment-payment}.ts`.

- **Reminders** (`features/reminders`): create/update/delete with validation (recurrence enum, positive custom interval, ISO-parsable due date, ACTIVE/PAUSED), per-reminder notification override (`custom` keeps sanitized offsets/hour/minute), derived `days_until_due / is_overdue / is_due_today`. Listing (and listing commitments) first rolls every overdue ACTIVE recurring reminder forward (UTC calendar maths, month-end clamped, capped at 1000 cycles). Notification settings use the device DTO (`mode`, `offsets_days`, `hour`, `minute`).
- **Commitments** (`features/liabilities`): joined reminder due date/status, `remaining_month`; create can make the monthly "<name> Payment" reminder; `PATCH` with `status: INACTIVE` pauses it, `reminder_due_date: null` deletes it, a date moves or creates it; deleting a commitment deletes its reminder. All in one DB transaction.
- **Pay now** `POST /api/liabilities/:id/pay {amount, asset_id?, paid_at?}`: one transaction records an expense on the account's payment line (default cash line that can move, else first cash line), logs a `liability_payments` row (`balance_applied`, `closed`) and pays a debt's balance down (closed at zero → INACTIVE + reminder paused). Anything not of category "commitment" is a debt (`debt`), the rest are `bills`.
- **Transactions now follow their commitment**: editing a linked expense's amount re-settles it, turning it into a non-expense un-settles and unlinks it, deleting it gives the payment back (balance, status, reminder). The temporary 409 guard is gone.
- `liability_payments` is read-only over the API (`GET /api/liabilities/payments[/:id]`); it is only written by Pay now, so balances cannot drift.

Deliberate differences: Pay now does not adopt an already-captured "twin" transaction (that needs the capture slice); amounts are rounded to 2 dp when settling; `category` is required when creating a commitment (the device allowed ""); no gold/Hijri anything here; orphaned payment rows survive deleting a commitment (as on the device).

Verification: tsc clean, 42 tests (5 new) against MariaDB, scriptc coverage 1709/1709 (Date setters and `Date` in unions are unsupported, so recurrence works on epoch milliseconds), native binary checked over HTTP (balance 1000→700, line 500→200).

Next: recurring (record/skip/rollover) → goals → zakat → tax-relief → capture (incl. twin matching for Pay now) → backup/receipts/vault.

## Phase 2c: business logic — recurring (repeating) transactions

Ported from `mobile/local/recurring-service.ts` (`features/recurring`).

- `POST /api/recurring {transaction_id, frequency?}` makes a transaction repeat (DAILY / WEEKLY / MONTHLY, default MONTHLY); the next date is one step after the transaction's own date and the transaction is linked back (`recurring_id`). `GET /api/recurring` lists running repeats, `GET /api/recurring/due` those due today or earlier.
- `POST /:id/record` creates the transaction on its due date (through the same ledger code, so the balance moves atomically) and advances the repeat; `POST /:id/skip {all?}` moves on without recording (all = every date that has come and still waits); `POST /:id/stop` ends it, recorded transactions stay. No raw PATCH/DELETE: it is a state machine.
- Monthly keeps the day of month, clamped in short months (31 Jan → 28 Feb → 31 Mar).

Deliberate differences: the server has no user timezone, so "today" is the `X-Today: YYYY-MM-DD` request header (else the UTC date) and a repeat is recorded at **midday UTC** (the device uses midday local time). Recording does not adopt an already-captured "twin" transaction (capture slice).

Verification: tsc clean, 44 tests (2 new) against MariaDB, scriptc coverage 1796/1796, native binary checked over HTTP.

Next: goals → zakat → tax-relief → capture (incl. twin matching for Pay now and repeats) → backup/receipts/vault.

## Phase 2d: business logic — goals (derived progress)

Ported from `mobile/local/goal-service.ts` (`features/goals`). The progress maths is pure and lives in `goals.progress.ts`.

- A goal stores no "saved" amount. It **reserves** part of one or more allocations (`goal_sources`) and progress is computed on every read from what those allocations hold now: fixed reservations are filled first by goal priority, then "whatever is left" ones; the reservation never changes, a gap shows as `shortfall`; a source whose allocation is gone is `missing`.
- `GET /api/goals` (active by priority, then completed newest first, each with `sources`, `current`, `progress`, `shortfall`, `reached`), `GET /:id`, `POST /` and `PATCH /:id` (sources sent inline and replaced wholesale), `DELETE /:id` (priorities renumbered), `POST /:id/complete` (freezes `completed_amount`, releases sources), `POST /:id/reopen` (bottom of the list, no sources), `POST /:id/move {direction: -1|1}`, `GET /source-options` and `GET /:id/source-options` (free amount per allocation after other goals' reservations).
- Raw `goal_sources` CRUD is gone: sources only change through their goal.

Deliberate differences: validation errors are 400 (a completed goal's sources edit is 409); allocations backing a goal are those of ACTIVE accounts; live-gold lines use their stored amount (see Phase 2a).

Verification: tsc clean, 47 tests (3 new, two of them pure) against MariaDB, scriptc coverage 1965/1965, native binary checked over HTTP.

Next: zakat → tax-relief → capture → backup/receipts/vault.

## Phase 2e — zakat

Ported `mobile/local/zakat-service.ts` and the arithmetic half of `hijri.ts`.

- `GET /api/zakat` — one entry per zakatable category (owned, zakatable allocations on active accounts): value, nisab, `nisab_reached`, `zakat_due` (2.5%), per-platform split, haul status (PENDING / DUE within 7 days / OVERDUE / UNKNOWN) and next due date in Gregorian and Hijri. The first time a category holds nisab its haul start is stored; nothing is written while nisab is unavailable.
- `PUT /api/zakat/tracker` — record a payment (`last_paid_date` also restarts the haul from that date). `PUT /api/zakat/haul-start` — set the haul start only.
- Nisab resolves to the client's state (`X-State` header, since the server has no GPS), then PPZ-MAIWP, then "unavailable"; it reads the existing `nisab_state_rates` cache.
- Generic tracker CRUD removed. Pure maths in `zakat.hijri.ts` and `zakat.haul.ts` (epoch ms, scriptc-safe).

Differences / open: Hijri dates are always the tabular estimate (no JAKIM e-Solat lookup or `hijri_cache` yet, so a day or two off the sighted calendar); "now" is the server clock; the device's own `nisab_cache` (BNM gold price) is unused.

Next: tax-relief → capture → backup/receipts/vault.

## Phase 2f � tax relief

Ported `mobile/local/tax-relief-service.ts` and `lhdn-relief-sync-service.ts`. The year is in the URL (the router has no query string).

- `GET /api/tax-relief/years/:year/caps` � 12 categories; defaults seeded once per user and year, edited rows never overwritten. `PUT .../caps/:key` `{cap_amount}` edits one.
- `GET .../summary` � claimed (sum of transactions tagged with the category and year), cap, remaining, over_cap. `GET .../transactions` � tagged transactions with receipt counts, for the evidence export.
- LHDN sync, now server-side: `POST .../sync/check` scrapes hasil.gov.my and records diffs against the user's caps (never writes caps); `GET /sync` returns pending diffs, unmatched categories, last error and `due` (90 days); `POST .../sync/apply` `{category_keys}` applies a subset; `POST /sync/dismiss` clears them. A failed fetch is recorded and leaves earlier results alone.
- New table `lhdn_sync_state` (per user). Generic caps CRUD removed.
- The page parser is regex-free (`tax-relief.parser.ts`) for scriptc.

Open: the live check against the real page reported PRS at 7,000 against the device default of 3,000 � check the page / anchor before trusting the default. The device's 90-day schedule becomes a client decision (`due`).

Next: capture ? backup/receipts/vault.

## Phase 2g � capture

Ported `capture-parser`, `capture-classifier`, `capture-recorder`, `capture-account-service`, `pending-transaction-service`, `payment-matching` and `liability-matching`. The phone reads the alert and sends it; the server parses, classifies and records it.

- `POST /api/capture/events` � one alert (`source`, `app`, `appLabel`, `title`, `text`, `postedAt`; iOS also `amount`, `merchant`). Returns `{status, transaction}`: `unreadable` (promo, TAC/OTP, failed, balance), `recorded`, or `skipped` (already captured, the same payment from a second app, confirmed a hand-recorded payment, or an app the user has no account for).
- Recorder rules as on the device: category from the alert's words, else the user's last choice for the merchant, else a keyword guess; out of one account and into another within 10 minutes becomes one transfer; Apple Pay runs are kept even with no account.
- Accounts: `GET /accounts`, `GET /accounts/:id/rules`, `POST /suggest`, `GET /rules`, `POST /rules/learn`, `DELETE /rules/:id`, `POST /link-waiting`. Log: `GET /log/last-id`, `GET /log/after/:id`, `POST /log/prune`. The generic CRUD on the log and rules is gone.
- Twin matching, both ways: **Pay now** and **recording a repeat** now adopt an alert already captured (closing the caveat from 2b/2c), and an alert arriving after a hand-recorded payment confirms it.
- `POST /api/liabilities/matches` `{transaction_id, liability_id}` counts an existing expense toward a commitment; `GET /matches/:id` says whether it can be undone; `DELETE /matches/:id` undoes it exactly.
- `transactions.service` gained `updateWithin(q, �)` and capture fields on `createWithin`, so these run inside one database transaction.
- The parser and classifier keep the device's regexes verbatim: scriptc compiles them (lookahead, `matchAll`) and the native binary gave the same results as the tests.

Open: `recordCapture` is not one database transaction (as on the device); if it fails after logging, the log row stays `pending` for a retry. The native Android listener and iOS shortcut still need pointing at this endpoint (client work).

Next: backup / receipts / vault specifics.

## Phase 2h — receipts, vault, backup metadata

Ported from `mobile/local/{receipt,vault,backup}-service.ts`. Files travel as base64 in JSON and live in LONGBLOB columns.

- **Receipts** (`/api/receipts`): `GET /by-transaction/:id` (metadata only, newest first), `POST /` (`transaction_id`, `file_name`, `mime_type`, `data`), `GET /:id` (with `data`), `DELETE /:id`. `size_bytes` is computed from the upload, never trusted from the client. The transaction must belong to the caller. Deleting a transaction already removes its receipts.
- **Vault** (`/api/vault`): `GET /` (metadata only, newest first), `GET /:id` (with `data`), `POST /`, `PUT /:id` (full replace of name/expiry/note/folder; the file is swapped only when `file: {file_name, mime_type, data}` is sent), `DELETE /:id`. `category` stays the constant `document`.
- **Backup** (`/api/backup`): `GET|PUT /settings` (defaults on first read, partial update, validated; status is PENDING/SUCCESS/FAILED), `GET /` history newest first, `POST /` record an attempt, `DELETE /:id`. The encrypted file itself stays on Google Drive and is built on the device; the key never reaches the server.
- Uploads are capped at 10 MB decoded (`shared/blob.ts`) so one upload fits in one MySQL packet. The HTTP layer itself has no body limit yet.
- Removed: generic list/PATCH on receipts, generic get/PATCH on backup history, generic PATCH on vault (now PUT).

Next: data import from SQLite, then real auth.

## Phase 3a — SQLite import

`POST /api/import` moves one device's data into the server. The app reads its SQLite tables (expo-sqlite) and sends the rows as JSON in the device's own column names; BLOBs go as base64.

```
{ "source_id": "<one stable id per device>", "dry_run": false,
  "tables": { "assets": [...], "asset_allocations": [...], "transactions": [...], ... } }
```

- **Ids are remapped.** Every row gets a new server id. A table `import_map (user, source_id, table, old_id, new_id)` records it, and references (asset_id, allocation_id, liability_id, recurring_id, transaction_id, goal_id, reminder_id, pay_from_asset_id...) are rewritten through it. Tables are processed parents first (`import.tables.ts`).
- **Repeatable.** Rows already moved for that `source_id` are counted as `already_imported` and skipped, so a retry or a second run adds nothing. Tables may also arrive in several requests, parents first; the map is reloaded each time.
- **Natural keys merge** instead of duplicating: zakat_tracker (category), tax_relief_caps (year, key), capture_account_rules (app, hint), goal_sources (goal, allocation), pending_transactions (fingerprint). The server's existing row wins and is not overwritten.
- **Singletons** (ui_settings, backup_settings, reminder_notification_settings) are applied once per device and never overwrite later server edits.
- **Dangling references** (the device has no foreign keys): an optional one becomes null, a required one skips the row; both are listed in `warnings`.
- **Ledger untouched.** Rows are inserted as they are, `applied_delta` included, not replayed through the ledger, so balances equal the device's.
- **Atomic, with a preview.** One database transaction; `dry_run: true` runs everything and rolls back, so the counts are exact and nothing is kept.
- Ignored on purpose (caches/device state): hijri_cache, nisab_cache, nisab_state_*, nisab_rates_cache, user_location, lhdn_sync_state.
- Not preserved: device `updated_at` (the server stamps its own); everything else, including `created_at`, is kept.

Request body size limit: done 2026-12-10, see below. (The app-side exporter is done, see below.)

### Phase 3a — app side (mobile)

- `mobile/services/server-import.ts` reads each SQLite table and calls `POST /api/import` as described above: parents first, 500 rows per request, files (receipts, vault) one per request as base64, then the three settings tables. Files over 10 MB are skipped with a note. A preview is one dry-run request without files.
- `mobile/local/server-import-state.ts` keeps this install's `source_id` in a new `server_import_state` table inside the database, so a backup restored onto another phone carries the same id and cannot be imported twice.
- `mobile/components/backup/server-import-card.tsx` ("Data server" card on the Backup screen: Preview, Move data, per-table result). It only appears when `EXPO_PUBLIC_DATA_API_URL` is set; that is a different host from `EXPO_PUBLIC_API_URL` (the nisab worker). Unset, nothing changes in the app.

### Replace (seed) push — one-time phone → server overwrite (2026-12-11)

User-initiated moves now overwrite in **both** directions; there is no merge. Push (phone → server) is a **one-time seed**, pull (server → phone, above) is an exact replace with a safety snapshot, unchanged. Server-first is the target: after seeding, the server is master and the phone mirrors it (offline-read mirror still to build, see Decisions).

- **Server:** `POST /api/import {replace: true}` in one transaction deletes the user's rows in every import table + singleton and clears `import_map`, then runs the normal import, then sets `data_seed_state (user_id PK, source_id, seeded_at)`. A second replace — from any device — is refused 409; an empty payload is refused 400; `dry_run` replaces roll back (counts are as-if-empty). `GET /api/import/seed-state` → `{seeded, source_id, seeded_at}`. Additive imports (retries, file uploads after seeding) are unaffected. Single authoritative phone is enforced by the flag per account, not by device roles.
- **App:** the Backup card saves the server's current export to `backup-safety/pre-server-overwrite-<ts>.json` **before** pushing (aborts if that fails), previews, confirms destructively, sends all non-file tables in one replace request, then uploads files one by one additively. Once seeded, the replace button is hidden (an "Upload missing files" additive recovery remains).
- **Verified:** backend integration tests (replace wipes only the caller's data, dry-run keeps everything including no flag, second replace 409, empty 400, additive after seed, other user untouched), mobile server-import tests 13/13 (snapshot ordering/abort, single-request replace, empty-phone refusal), `scriptc coverage` 100%. Live backend restarted on the new binary 2026-12-11 (`data_seed_state` created, 0 rows); the user pressed Replace the same day (13:04) and seeding succeeded. **Incident same day:** with the pre-fix build, "Upload missing files" re-ran the full additive import after each copy rotated the source_id, quadrupling the server dataset (44 assets / 264 transactions). Deduped 2026-12-11 from a full `mysqldump` snapshot by deleting the duplicate subtrees (lowest ids kept), counts back to 11/66 with zero orphan references. Fixed in `db0ffd9`: that button is now files-only via the receipts/vault APIs with existence checks, and seeded installs have no additive-import UI path. Dev tools (debug builds only, Backup screen header) expose the retry loop: **Delete all server data** (`POST /api/import/dev-reset-all`), **Reset seed flag to 0** (`POST /api/import/dev-reset-flag`, flag only, data kept) and **Seed server from this phone** (the normal replace flow). Both resets are refused unless the server has `DEV_RESET_SECRET` set and the caller presents it as `x-dev-reset-secret` (constant-time compare; debug builds bake `EXPO_PUBLIC_DEV_RESET_SECRET`); they delete only the caller's rows/objects. The old `AUTH_DEV_USER_HEADER` bypass was removed entirely (2026-12-11): live tests and seed scripts now register real accounts and use Bearer tokens, so no env flip can re-enable header trust.

### Offline mirror reads (server-first phase A, 2026-12-11)

SQLite is the mirror in server mode; the server stays master. Mirror refresh = the exact-replace pull over all replaced tables **except** `pending_transactions`/`capture_account_rules` (capture stays device-local in server mode, and a refresh must never delete pending captures), with no safety snapshot (the mirror is regenerable from the server and the replace is transactional) and no `source_id` rotation. It runs only when the seed flag is set (so unseeded phone data can never be wiped by a refresh), at most every 15 minutes, triggered on launch/foreground, on switching to Server, and after seeding. A successful manual pull also stamps the mirror. The stamp is `backup-safety/server-mirror.json` (no schema change).

Reads (29 dispatchers across assets, transactions, liabilities, goals, reminders, repeats, zakat, tax relief, LHDN state, receipts, vault, settlement lookups, notification settings) try the server first; on network failure only (`ServerApiError` status 0) they fall through to the existing local SQLite implementation and record the fallback (`local/remote/offline.ts`). Writes never fall back — they keep the clear error, so no offline edits exist to lose on refresh. A banner (`components/offline-banner.tsx`) shows "Offline — showing this phone's last synced data (as of …)" while fallback data is on screen. Verified: new `offline-fallback` tests (mirror reads serve data, writes fail changing nothing, 401 does not fall back), parity live still 13/13, mobile suites 427 passed. Before this, offline server-mode reads showed silently empty screens. Seeded installs are server-first permanently (2026-12-11): `ensureSeededServerMode()` flips a signed-in seeded install to Server mode on launch/foreground/sign-in (fresh phones land straight on server data + mirror pull), and the Backup card hides the data-source toggle once seeded (status line instead). Unseeded installs keep the toggle so their local data stays reachable for the seed push; fully retiring device mode remains the two-code-paths decision above.

### Object storage for receipt/vault files (2026-12-11)

File bytes live in filesystem object storage behind `src/shared/storage.ts` (`putObject`/`getObject`/`deleteObject`, keys `<userId>/<random hex>`, root `FILE_STORAGE_DIR` default `data/files`, gitignored). Rows keep `storage_key` (server-only column; drift test lists it as a server-only column) plus an empty placeholder in the legacy NOT NULL `data` LONGBLOB — legacy rows without a key still read their BLOB. Wire format is unchanged base64 JSON everywhere (receipts/vault APIs, import, export, phone mirror), so no client change was needed: export materializes bytes from storage, import decodes into storage, vault swap deletes the old object after a successful update, account delete removes the user's objects. Per-user quota `USER_FILE_QUOTA_BYTES` (default 0 = unlimited) counts receipts + vault together and is enforced on uploads/swaps, not on import. **Backups must now include `data/files` alongside the DB dump.** Verified: files/import/export/account-delete/isolation suites pass (storage assertions: row placeholder empty with key set, missing object fails loudly, quota across both tables, swap deletes old object); scriptc coverage 3828/3828 static; live backend restarted (`storage_key` columns added by `ensureColumn`). Dropping the `data` column server-side remains a later phase. An S3/MinIO implementation later only replaces `storage.ts` internals.

### Offline write queue (phase B1, 2026-12-11)

Creates only: `createTransaction` and Pay now. Offline, the write executes through the local implementations under a force-local scope (`withLocalExecution` in data-source.ts — every dispatcher, including nested settle/twin/adjust calls, takes its local branch) and queues an op with a client UUID in `sync_outbox` (device DB v34, device-only table, never touched by mirror replace). On reconnect, ops flush oldest-first through the normal remote endpoints carrying `client_uuid`; the server dedups on `sync_dedup (user_id, client_uuid)` written in the same transaction as the write, so a lost ack retries safely. Mirror refresh flushes the outbox first and does not pull while ops remain pending (dead-lettered failed ops do not block). Server rejections mark the op `failed` (kept, with the error) instead of retrying forever; the optimistic local row stays until the next pull replaces it. Multi-device convergence: ops are delta operations applied by the server in arrival order, never absolute amounts — two phones offline at 1000 spending 100 and 50 both converge to 850 after sync. Excluded from the queue (still fail clearly offline): edits/deletes, set-total, account/liability/goal creation, record-repeat, receipts/vault uploads. Verified: server dedup tests (create/pay apply once per uuid, per-user scoping, over-long uuid refused), mobile queue tests (offline apply + queue, flush clears, re-flush sends nothing, rejection dead-letters), parity live still 13/13, mobile suites 439 passed, scriptc coverage 100%, live backend restarted with `sync_dedup` created.

### Offline write queue extended (phase B2, 2026-12-11)

The queue now also covers **record-repeat**, **receipt uploads** and **vault uploads**, all deduped server-side (`repeatRecord`/`receipt`/`vaultDocument` in `sync_dedup`, written with the row in one transaction). Offline receipts queued behind an offline-created transaction flush against the server transaction id: acked creates persist their local→server id remap into still-pending receipt payloads, so a flush that stops between the transaction and its receipt does not strand the receipt (integration fix over the subagent version, which only remapped within one flush). Failed ops get a small **Failed to sync** section on the Backup screen (kind + error, Retry all with the same UUIDs in original order, per-op Discard; discarding keeps the optimistic local row until the next pull). Still excluded (fail clearly offline): edits/deletes, set-total, account/liability/goal creation. Verified after integration: backend full suite 220/220 on MySQL 8 (with a seeded `seq_1_to_5000` table standing in for MariaDB's), mobile suites 443 passed, parity + recurring live 14/14, scriptc coverage 100%, live backend rebuilt/restarted. Stopped-repeat parity landed alongside: server record/skip/update no longer reject STOPPED repeats (device semantics: allowed, status untouched).

## Hand-off: what is NOT ported yet (scope: existing features only)

Scope rule from the owner: finish porting what the mobile app already has. **Do not add new features** (no real auth, no sync design, no deployment, no new endpoints beyond the ports below). Everything that touches `mobile/` is done **last**.

### Still to port (server side only)
1. **Reports (DONE, Phase 2i)** — `mobile/local/report.ts` pure functions over transactions: `buildMonthReport`, `buildPeriodReport`, `buildHistory`, `buildPeriodHistory`, `zakatPaidInYear`, `uncategorisedCount`, `foldSlices`, `shiftMonth`, `toYearMonth`, `sameMonth`, `monthOf`. No `reports` feature exists in `src/features`. **All server-side ports are done; the next step is the mobile phase below.** (Was: needs the usual folder: routes, controller, service, tests, plus `migration.md` notes. The month/period context must come from the client (headers like `X-Today`), not the server clock.)
2. **Static nisab fallback (DONE, Phase 2j)** — `mobile/local/nisab-static-fallback.ts` (`STATIC_NISAB_FALLBACK`, `getStaticFallbackFor`, notes in `mobile/local/SCRAPING.md`). Unchecked whether `nisab.bnm-reference.ts` covers it. Compare, then port or confirm equivalent.
3. **State location (CONFIRMED nothing to port, Phase 2j)** — `mobile/local/state-location-service.ts` is replaced by the `X-State` request header. Confirm that nothing else needs a server copy; likely nothing to port.

### Not ported on purpose (stay on the device)
- `mobile/services/backup.ts` (SQLite-file snapshot, encrypted, to Google Drive) and the Drive client/encryption.
- Notification scheduling and background tasks in `mobile/services/*` (read local SQLite).
- `dev-seed.ts`, `dev-capture-samples.ts` (dev tooling).

### Deferred, out of scope for now
Real auth (the `x-user-id` header is a placeholder), cross-user ownership validation of referenced ids, request body size limit, additive server schema migrations, MySQL 8 / caching_sha2 testing, local-first vs server-first sync decision, JAKIM Hijri, zakat "now" on server clock, unused BNM gold nisab cache, PRS 7,000 vs 3,000 LHDN check, `recordCapture` not one DB transaction, live-gold lines using stored amount, deployment (Dockerfile, TLS).

### Mobile work, done LAST (after all server ports)
- **Stashed, not lost:** `stash@{0}` = former commit `6b1a43b` "feat(mobile): move this phone's data to the data server from the Backup screen" (never pushed). It holds the app-side exporter: `services/base64.ts`, `services/server-import.ts`, `local/server-import-state.ts`, `server_import_state` table in `local/db.ts`, `components/backup/server-import-card.tsx` (+ its insertion in `components/backup/index.tsx`), `services/__tests__/server-import.test.ts`, and a few migration.md lines. After all ports: `git stash pop`, rerun the mobile tests, re-commit and then push.
- Switching the mobile screens from local SQLite to the server, pointing the Android listener / iOS shortcut at `POST /api/capture/events`, and fixing the Backup screen text "Your data is never sent to any Finance App server." all belong to this last phase.

## Phase 2i - reports

Ported `mobile/local/report.ts` and the period maths of `components/transactions/period.ts` (`features/reports`). Read-only: every figure is derived from the user's transactions on each call, so it always agrees with the transaction list.

- `GET /api/reports/:kind/:date` - `kind` is day | week | month | year | all, `date` is `YYYY-MM-DD` in the client's calendar or `today`. Returns `period`, `expenses`, `income` (total + slices, largest first), `savings` (income, expenses, invested, net, kept), `transactionCount` and `uncategorised` (expenses with no category).
- `GET /api/reports/:kind/:date/history/:count` - income and expenses for the last `count` (1..60) periods of that kind, oldest first (covers `buildHistory` and `buildPeriodHistory`).
- `GET /api/reports/zakat-paid/:year` - zakat expenses paid in a calendar year.
- Counting rules are the device's: "debt" shows as `commitments`, untagged is `other`, the `investment` category is neither spending nor earning (bought minus sold = `invested`), transfers are never counted.
- **Calendar comes from the client:** `X-Tz-Offset` header, whole minutes east of UTC (480 for Malaysia, default 0, range -840..840). Day/week (Monday start)/month/year boundaries are computed in that local calendar with epoch-ms maths, so a transaction at 17:00Z on 30 Nov counts in December for +480.
- `foldSlices` is ported as a pure helper (`reports.calc.ts`, tested) but not exposed: it only trims chart slices, which stays a client presentation step. `shiftMonth/toYearMonth/sameMonth/monthOf/uncategorisedCount` have no endpoint: they are covered by `shiftPeriod`, the `month` kind and `uncategorised`.
- An empty-string category is treated as no category, as the device does.

Verification: tsc clean, 9 new pure tests (periods, slices and savings split, timezone edge, fold, history, zakat, header), `scriptc coverage --fail-on=blockers` 3130/3130 static (100%). Not run: the endpoints over HTTP against MariaDB / the native binary (the service is a thin read over `crud.list`).


## Phase 2j - static nisab fallback, state location

- `nisab.bnm-reference.ts` was NOT equivalent to the device's `nisab-static-fallback.ts`: it is only a plausibility guard for Gemini figures. The hand-collected snapshot (2026-08-31, all 14 jurisdictions) is now `features/nisab/nisab.static-fallback.ts`, generated from the mobile file so no figure was retyped.
- `getAllStatesWithFallback()` (nisab.service) = cache rows, plus the snapshot for every state with no cached row (a cached value always wins; `isScraped` is true when the snapshot has a source URL, so Perlis and Sarawak stay "ai_fallback"). `zakat.resolveNisab` uses it, so a cold or partly refreshed database no longer makes zakat `unavailable`; it only does if PPZ itself were missing, which the snapshot now prevents.
- `GET /api/zakat/nisab-states` is unchanged and still cache-only (empty = cold), because the mobile client has its own snapshot tier.
- State location: `matchState` turns a GPS reverse-geocoded region name into a state key and the result is stored in the device-only `user_location`; the server just receives the key in `X-State` (unknown keys fall through to PPZ). Nothing to port.
- Verification: tsc clean, 3 new pure tests (14 keys match `STATE_KEYS`, only Perlis/Sarawak lack a source, lookup), full suite 73 passed / 44 skipped (DB tests need `MYSQL_TEST_URL`), `scriptc coverage` 3140/3140 static. The zakat DB integration tests were not run here; they seed the cache so they are unaffected in principle.

Server-side ports are complete for the scope rule. Remaining: the mobile phase (stash pop, exporter, switching screens, capture endpoint, Backup screen text).

### Mobile phase, first steps (uncommitted)

- Backup screen text no longer claims "never sent to any Finance App server" when the Data server section is present: in the development and server builds it says only that section sends data there, on a button press. Other builds keep the old text.
- Temporary data-source switch (`mobile/local/data-source.ts`, card in `components/backup/server-import-card.tsx`): This phone (SQLite) / Server, an editable server address (must be an IP or host, localhost/127.x/0.0.0.0 are refused because on a phone they mean the phone), and a "Save & test" that calls `GET /health`. **It only records the choice for now; screens still read SQLite** (item 3 is on hold).
- Third build variant `server` (`com.lumvyr.zakattracker.server`, "Zakat Tracker (Server)"): `app.config.js`, `eas.json` profile, `scripts/build-apk.ps1 -Env server` (bakes `http://<LAN IP>:3000`), cleartext-HTTP plugin. Details and the missing Google OAuth client are in `mobile/env.md`. (Removed later: no server variant/package exists anymore — preview/production carry server mode, the switch is always shown, and cleartext HTTP is enabled in every build. See `mobile/env.md`.)
- Still on hold: pointing the Android listener / iOS shortcut at `POST /api/capture/events`, and making the screens read from the server.

## Mobile phase, server mode for all screens (uncommitted)

When the Backup screen toggle is set to Server, every exported function in the local/*-service.ts files starts with: if (isServerMode()) return remote.fn(...). The remote modules are in mobile/local/remote/ and have unit tests (mocked fetch) plus *.live.test.ts suites that run with LIVE_SERVER_URL=http://127.0.0.1:3000.

Covered: assets, transactions, payment matching, recurring, liabilities (including Pay now), reminders and their notification settings, goals, zakat, tax relief, LHDN sync, receipts and vault.

Stays local: capture (item 2, not wired), Google Drive backup, theme and dock.

Not available in server mode (throws): createTransaction with liability_id, recurring_id or capture_* set; linkTransaction; markConfirmedByAlert.

Server gaps to fix later:
- POST /api/recurring takes the day of month and first due date from the UTC date. It should use x-tz-offset.
- No endpoint sets a transaction's liability_id, recurring_id or capture_* fields, or adjusts a balance by a delta.
- PATCH /api/assets/allocations/:id rejects amount 0.
- No endpoint for a payment's previous_fields, no bulk receipt delete, and no read-only LHDN check.
- Reminder status COMPLETED and a liability with no category are rejected by the server (the device allows both).

Known differences: settleLiability, unsettleLiability and resettleLiability do nothing in server mode because the server settles inside the same transaction. Hijri dates use the server estimate. getAllTransactions re-sorts by the phone's local day.

## Checklist for 2026-12-10

Status as of 2026-12-11. [x] done, [ ] to do, [~] waiting on someone else.

Tags:
- [NEW FEATURE] does not exist yet and has to be designed and built. Important for going fully to the server.
- [GAP] exists but is incomplete, or behaves differently from the device.
- [VERIFY] needs a check on real data before it can be trusted.
- [DECISION] a product choice to make first.
- [HOLD] paused on purpose.

### [NEW FEATURE] Server to device (MySQL to SQLite), two-way data
Today only SQLite to MySQL exists (app: services/server-import.ts, server: POST /api/import).
- [x] Rule chosen: replace the device data with the server's, not merge (2026-12-10).
- [x] Server: GET /api/export returns the user's rows for every table in the shape the import reads (`{ exported_at, counts, tables }`), read in one transaction (done 2026-12-10). Ids are the server's own and every reference already points at a server id, so a replace on the device can use the rows as they are. user_id is dropped. The file tables (receipt_attachments, vault_documents) are left out by default; ask for them with `?tables=receipt_attachments,vault_documents` (any `?tables=` list works, output is parents first). Ctx now carries `query`.
- [x] Server: round-trip test (import, export, import the export for another user, export again, same data) in test/features/export.integration.test.ts (done 2026-12-10).
- [x] App: services/server-export.ts downloads the export (plain tables in one request, each file table on its own) and writes it in one transaction; an empty server is refused (2026-12-10).
- [x] App: safety snapshot first (`createServerCopySafetySnapshot` in services/backup.ts, kept at backup-safety/pre-server-copy-safety.sqlite, separate from the pre-restore copy). It runs after the download succeeds and before anything is deleted.
- [x] App: "Copy server data to this phone" card under the import card on the Backup screen, with a confirm alert, progress text and a before/after count per table; it invalidates every cached query afterwards.
- [x] Ids: the export uses the server's ids and every reference already points at them, so the phone adopts them as they are. After a copy the install gets a NEW import source id (and last_import_at is cleared): its ids are now the server's, so a later "Move data" would add copies instead of silently matching rows by the wrong ids. The confirm text tells the user not to move the phone's data again.
- [x] Local-only data on a replace: appearance, backup settings, reminder-alert settings, Drive backup history and the caches (Hijri, nisab, saved location) are kept. Everything else the import moves is replaced, INCLUDING capture rules and captured alerts (their ids point into transactions and account lines, which change). If the server has none, they are lost; the safety snapshot is the way back. Capture stays on HOLD.
- [x] Tests: services/__tests__/server-export.test.ts (replace, ids and links, files as bytes, timestamp format, device settings kept, source id rotated, empty server refused, rollback on a failed write, snapshot failure stops first, server error). [x] Live run (2026-12-10, throwaway MariaDB, seeded user): export, import into a second user, export again: 19 tables, 0 count differences; re-import idempotent; mobile *.live suites pass. [ ] Still to do: a pass on a real phone.

### [HOLD] Capture (item 2)
- [x] Wire the capture endpoints in the app (alerts, accounts, confirm). (done 2026-12-11: server mode POSTs raw alerts to /api/capture/events from services/transaction-capture.ts — the native queue is the offline queue, failures stay queued and retries dedupe server-side by fingerprint; capture-account-service, pending-transaction-service reads/prune and linkWaiting dispatch to local/remote/capture.ts with mirror fallback on reads; learn is best-effort (swallowed in learnFromLinkedTransaction); capture rules now join the offline mirror, the pending log stays server-side; setup-sheet privacy copy is mode-aware)
- [x] Make createTransaction with capture_* fields, and markConfirmedByAlert, work in server mode. (done 2026-12-10, see Transaction ties under Server gaps below)

### Server gaps
- [x] POST /api/recurring uses X-Tz-Offset for the day of month (done 2026-12-09).
- [x] Transaction ties (2026-12-10): POST /api/transactions now accepts liability_id, recurring_id and capture_source/app/hint (each liability and repeat must belong to the user, and a rejected create leaves no row and no balance change); POST /api/transactions/:id/link {liability_id?, recurring_id?}; POST /api/transactions/:id/capture {source, app?, hint?} (fills empty capture fields only, like the device's COALESCE). The app's createTransaction, linkTransaction and markConfirmedByAlert no longer throw in server mode.
- [x] POST /api/assets/allocations/:id/adjust {delta} -> {applied}: one atomic UPDATE, so two phones cannot lose an update; a balance may land on 0 or go negative; false for a missing or live-gold line. The app's adjustAllocationBalance is now one request (it was read-then-PATCH and threw on 0).
- [x] GET /api/liabilities/matches/:id now also returns previous_fields (what the match overwrote); previousFieldsOf uses it instead of listing every payment.
- [x] DELETE /api/receipts/by-transaction/:id -> { deleted }; deleteReceiptsByTransaction is one request instead of a list plus one delete per file.
- [x] POST /api/tax-relief/years/:year/sync/preview: fetches and diffs without writing the sync state (a failed fetch is 502, and the app throws like the device). checkForUpdates uses it. Note: like the other tax-relief reads it still seeds the year's default caps if missing.
- [x] PATCH /api/assets/allocations/:id now accepts amount 0 (2026-12-10), since adjust can already reach 0; creating a line still needs a non-zero amount.
- [x] The server accepts reminder status COMPLETED and a liability with no category (stored as ""), as the device does (2026-12-10).
- [x] [NEW FEATURE] Real authentication instead of the x-user-id header (2026-12-10).

### Backup
- [x] Warn on the Backup screen that Drive backup and restore only cover the device while Server mode is on (or back up the server data instead). (already in the app: `components/backup/index.tsx` shows a "Server mode is on" alert saying backups here only cover this phone, verified 2026-12-11)
- [x] [DECISION] Decide whether the app should use the server's backup-metadata endpoints. (decided 2026-12-11: no, for now — the app stays on the device Drive backup; the encrypted file is built on the phone and the key never reaches the server)

### Builds and checks
- [~] Preview APK with the server feature (DATA_SERVER=1), building locally.
- [x] Install server_v1.0.0-2.apk and the new preview APK, then compare device data and server data on a phone. (done 2026-12-11, all pass)
- [x] Restart the backend so it runs the recurring-date fix. (done 2026-12-11: rebuilt `dist/server`, restarted on the new binary, `/health` OK)
- [~] Google OAuth client for com.lumvyr.zakattracker.server: DEVELOPER_ERROR may be propagation delay, retry later.

### Housekeeping
- [x] Commit the mobile server-mode work, seed.mjs, the build changes and these notes.
- [x] Update mobile/env.md for the preview build's data-source switch (DATA_SERVER=1).

### [NEW FEATURE] Not built yet, important before going fully to the server
- [x] Authentication and per-user accounts (2026-12-10, see "Phase 4 - authentication" below). Email + password, plus a one-time email code to sign in without the password. Google sign-in planned for later.
- [x] Server to device copy, and a rule for two-way data (see the section above): replace or merge, with conflict handling for rows changed on both sides. (done 2026-12-10: replace-not-merge, see "[NEW FEATURE] Server to device" above)
- [x] Offline behaviour in server mode: every screen needs the network, nothing queues writes. Decide between clear errors and a write queue with retry. (decided + phase A built 2026-12-11: reads fall back to the SQLite mirror with an offline banner, writes fail clearly with no queue yet — the queue is phase B; see Phase 3a mirror notes)
- [x] Capture on the server (alerts, pending transactions, capture accounts), so it follows the user to a second device. (done 2026-12-11, see the Capture section above)
- [x] Settings on the server: UI settings, saved GPS state, Hijri and nisab caches (they are SQLite-only today). (done 2026-12-11 scoped: per-user `state_key` + `tz_offset_minutes` + `hide_amounts` sync via server `ui_settings`; theme/dock followed on 2026-12-11 (same sync pattern, raced against a 1.5s budget so startup never blocks; Hijri/nisab caches stay device-local by design — caches are regenerable, not user settings)

### [GAP] Data that stays in SQLite even in server mode
These local files read SQLite directly and have no server switch:
- [x] capture-account-service, capture-recorder, pending-transaction-service: captured alerts and pending transactions stay on the phone and are separate from the server's capture tables. (resolved 2026-12-11: all three dispatch in server mode — recorder's recordCapture remains the device-mode implementation only, server mode ingests raw alerts server-side; logCapture/mark* stay device-side internals with no server endpoints, by design)
- [ ] ui-settings-service, state-location-service, hijri, nisab-resolver, nisab-state-sync-service: UI settings, the saved GPS state and the caches stay on the phone. (partially resolved 2026-12-11: hide-amounts, theme, dock slots and detected state sync to server `ui_settings`, stored state is pulled on a fresh phone; only the Hijri/nisab caches remain device-local by design)
- [ ] backup-service, services/backup.ts: backup and restore only cover the device.

### [VERIFY] Moving the data over
- [x] Run the import on a copy of real data, then compare per-table row counts, per-account totals, the zakat figure and the liability balances between device mode and server mode. (done 2026-12-11: snapshot of the live DB restored to a copy, exported the real user, imported into a fresh DB, exported again — all 21 tables same row counts, numeric sums equal except `goal_sources` server ids, zakat due total identical on both sides)
- [ ] Import is device to server only. After it, device and server diverge with no merge. Editing both sides and importing again can leave stale copies.
- [ ] Ids are remapped on import, so a row's id on the server differs from its id on the device. Check that nothing stored outside the database (scheduled notifications, shortcuts) points at the wrong row.
- [x] Confirm receipt and vault files arrive intact (one request per file). (the real snapshot held 0 receipt/vault files; file round-trip is covered by the import/export integration tests, passing on MySQL 8 on 2026-12-11, and the app-side live run of 2026-12-10)

### [GAP] Values that come out slightly different on the server
- [ ] Hijri dates use the server's tabular estimate and can land a day off from the device's calculation.
- [ ] Day boundaries follow the phone's x-today and x-tz-offset. Near local midnight a few rows can group under a different day or month. The app re-sorts the transaction list by the phone's local day to compensate.
- [ ] Gold values (quantity times gram price) and account totals are recomputed in the app on top of the server's rows, which use the stored amount.
- [ ] Reminder days_until_due, is_overdue and is_due_today are computed on the phone's clock, not the server's.
- [ ] Server timestamps are ISO strings, not the SQLite CURRENT_TIMESTAMP format, and user_id is mapped to null or undefined.
- [x] The device allows recording a stopped repeat; the server rejects it. [DECISION] which side should change. (decided + done 2026-12-11: server aligned to device — record/skip/update on a stopped repeat are allowed and leave it STOPPED; the race probe guards remain. Covered by recurring integration tests + parity scenario.) (Resolved 2026-12-10: reminder COMPLETED and a liability with no category are accepted by the server too, see Server gaps above.)

### [NEW FEATURE] / [DECISION] Needed to keep it stable after the checklist above is done
- [ ] [DECISION] Sync rule for two-way data. Replace-only is simple and safe but overwrites the other side. Merge needs conflict rules, delete handling and a way to tell which side changed last. Pick one before building the server-to-device copy, because this is where data loss would come from.
- [x] [NEW FEATURE] Schema-change routine (2026-12-10): `test/shared/schema-drift.test.ts` loads the phone's real schema and migrations (`mobile/local/db.ts` on an in-memory node:sqlite, via the `expo-sqlite` alias in `vitest.config.ts`) and compares it with the server tables in `src/shared/schema.ts`: every table is on both sides or listed as one-sided on purpose (with the reason); shared tables have the same columns, the same kind of type (INTEGER/REAL/TEXT/BLOB against INT/DOUBLE/VARCHAR/DATETIME/LONGBLOB) and the same NOT NULL; a server table's column list (used to validate bodies) matches its own CREATE TABLE; the app's import list (read from `mobile/services/server-import.ts`) covers every shared data table. Allowed differences are listed at the top of the test: phone-only tables (caches, `server_import_state`), server-only tables (auth, `nisab_meta`, `import_map`), `nisab_state_rates` (different purpose), `lhdn_sync_state.id`, and the server's own `created_at`/`updated_at` audit columns (NOT NULL with a default). A new table or column on one side now fails the backend tests until the other side, the import and the export follow, or the difference is listed with a reason. Checked by adding a phone column and by changing a server type: both fail. Not covered: the export side's list (it is generated from the same server tables), and indexes.
- [x] [NEW FEATURE] Parity tests: `mobile/local/__tests__/parity.live.test.ts` runs one scenario (accounts and lines, 10 small expenses, income, transfer, edit, delete, adjusts, set total, move, Pay now x3 incl. an overpay, a goal, tax-relief claims, a large zakatable account) through the app's own service functions on in-memory SQLite and then in server mode against a live backend, and compares accounts, ledger, commitments, goals, tax relief, zakat and reports to the cent (and the server's own report endpoint against the phone's report). Run: start a throwaway MariaDB and the server with `AUTH_DEV_USER_HEADER=1`, then `LIVE_SERVER_URL=http://127.0.0.1:<port> npx jest local/__tests__/parity.live.test.ts` (skipped without `LIVE_SERVER_URL`). Passes 9/9 (2026-12-10); checked that it fails when the phone's zakat rounding is removed. Known difference kept out of the comparison: Hijri dates. Extended 2026-12-11 to also cover recurring repeats (record/skip/edit/stop), reminders (roll-forward and days until due), a Hijri drift bound (≤2 days between tabular and calendar), near-midnight day/month grouping (run with `TZ=Asia/Kuala_Lumpur`), live-gold lines at the same stored/live value, and an overdrawn (negative) line — 13/13 pass on MySQL 8. Live-gold price *refresh* remains client-sent by design (see GAP values below).
- [x] [VERIFY] Real-device pass: install the preview and server APKs and walk through every screen in both modes (layout, navigation, error messages, the switch, the import card). Jest and the API tests cannot see these. (done 2026-12-11, all pass)
- [ ] [DECISION] Two code paths: every new feature is written twice (the local service and the remote module) and tested in both. Decide whether device mode stays long term, or server mode becomes the only path and device mode becomes a cache. (retirement phase 1 done 2026-12-11: manual toggle removed, mode is automatic — seeded installs are Server, unseeded stay on this phone until the one-time seed; phase 2 = sign-in gate + deleting device branches, pending offline-write/outbox coverage of the remaining create kinds)
- [ ] [GAP] Speed in server mode: every action adds a network round trip and some screens make several calls. Measure the slowest screens, batch the calls where needed, and review the 30-second timeout and the error message shown when the server is slow or unreachable. (measured 2026-12-11 against a snapshot copy of the live DB, loopback, 15 runs each: slowest `/api/tax-relief/years/:year/summary` 23 ms median, `/export` 37 ms, assets/goals/zakat 6–9 ms, everything else ≤5 ms — server time is not the bottleneck at current scale and each screen load is 1–few calls, so no batching is indicated yet; phone/Tailscale network time still to observe on device, and the 30-second timeout / slow-server error message still to review)

### Needed for multiple users
- [x] [NEW FEATURE] Data isolation tests: an automated test that user A cannot read, change or delete user B's rows through any endpoint. Most queries are scoped by user_id, but some are hand-written, and that is where leaks happen. Done: `test/features/isolation.integration.test.ts` (5 tests; a completeness check fails when a new id route has no attack; 2026-12-11 the missing `PATCH /recurring/:id` attack was added and the suite passes on MySQL 8 except the MariaDB-only `seq_1_to_5000` test).
- [x] [GAP] Concurrent writes: two phones on the same account saving at the same moment could corrupt balances. Done 2026-12-10: `test/features/concurrency.integration.test.ts` (10 races) reproduced 9 real failures on MySQL 8.0 (a transaction deleted from 4 phones gave the money back 4 times, parallel Pay now calls paid a debt down once, a repeat recorded 6 times, set-total landed on 1700 instead of 500, duplicate goal priorities); now fixed with row locks. `crud.getById` and `loadLiability` take `forUpdate`; transaction update/delete, match/undo (the transaction row is the lock), settle/unsettle (balance read under lock), recurring record/skip (repeat read under lock inside the transaction), goals (`lockGoals`) and the account row (`lockAccount`: move, set total, add/delete/default line, value history) all lock before they read what they write. Lock order: transaction -> commitment -> account -> lines; a deadlock still surfaces as 1213 and is rerun. Passes 3/3 on MySQL 8.0.46 and on MariaDB 11.8. Not enforced (same on the device): a goal may reserve more than a line holds.
- [x] [VERIFY] Hand-written SQL: the MySQL client has no prepared statements, so every value relies on escaping. Done 2026-12-10: `test/shared/hostile-input.test.ts` (client level: 30 hostile strings, placeholders inside values, hostile identifiers and objects, stacked queries refused, NO_BACKSLASH_ESCAPES off on every pooled connection) and `test/features/hostile-http.integration.test.ts` (through the routes: free text in assets, goals, liabilities, reminders, vault and ledger entries round-trips byte for byte; PATCH with hostile keys; sign-up, sign-in and email-code with hostile email/password; hostile Authorization and x-user-id; hostile path ids, report and tax-relief segments, export `tables`, x-today / x-tz-offset / x-state; malformed JSON and wrong types; no 5xx anywhere). It found one bug, fixed: a malformed `%` in a path (`/assets/%`) crashed the router with a 500, now 400 (`decodeSegment` in `src/shared/http.ts`). MySQL 8.0.46 run done 2026-12-10 (mysql:8.0 with mysql_native_password): the whole suite passes there except the MariaDB-only `seq_1_to_5000` test in `mysql-client.integration.test.ts`; `caching_sha2_password` is still untested. Note the API trims leading and trailing whitespace from text fields.
- [x] [NEW FEATURE] Account lifecycle: sign-up, a per-user data export, and a full account delete that removes every row and file (Malaysia's PDPA expects the delete and the export). Done: `POST /api/auth/delete-account` (password, or a session opened with an email code in the last 15 minutes) deletes every row and file of the account plus its sessions in one transaction; export is `GET /api/export` (the app uses it for "Copy server data to this phone"); `test/features/account-delete.integration.test.ts` checks every table with a user_id column is empty afterwards. App: Delete account on the Backup screen.
- [x] [NEW FEATURE] Per-user settings on the server: timezone and state are sent per request today. Background jobs (advancing reminders and repeats) need them stored for each user. (done 2026-12-11: `ui_settings.state_key` synced from GPS detection and used as zakat nisab fallback when no `X-State` header; latest `X-Tz-Offset` captured per user in auth and used as reports fallback when no header. Header still wins when sent. Note `setServerState` had never actually been called, so server-mode zakat always used PPZ before this.)
- [x] [NEW FEATURE] File storage: receipts and vault documents are stored in MySQL. Move them to object storage with per-user quotas. (done 2026-12-11 filesystem-backed, see Phase 3a storage notes; S3/MinIO swap later only changes `shared/storage.ts`)
- [x] [NEW FEATURE] API versioning: old app versions keep calling after the server changes. Add a version check and keep changes backward-compatible. (phase 1 done 2026-12-11: GET /health advertises api_version + min_client_api_version additively (src/shared/version.ts); the app sends x-api-version on every request (main client plus the import/export/live-auth fetchers) and probes /health at launch/foreground via local/api-version.ts — too-old builds get a non-blocking update banner, nothing is rejected and a missing header always passes, so seeded phones and seed scripts are untouched; bump API_VERSION only on breaking wire changes and raise MIN_CLIENT_API_VERSION only once a newer build exists — a future 426 from the server already maps to plain update words in server-api.ts)
- [ ] [DECISION] Encryption: on the device, backups are encrypted with a key that never leaves the phone. On the server the data is readable by whoever runs it. Decide whether that is acceptable or whether to encrypt at rest.

### Needed for syncing between devices
- [ ] [NEW FEATURE] Change tracking: updated_at and deleted_at (tombstone) on every row, plus a server cursor, so a device asks only for what changed. Without tombstones, deletes never reach other devices.
- [ ] [NEW FEATURE] Ids created on the device: use UUIDs instead of auto-increment ids. This removes the id remapping the import does today and stops offline-created rows from colliding.
- [ ] [NEW FEATURE] Retries: every write carries an idempotency key, so a retry after a timeout or from an offline queue does not create a duplicate transaction or payment. (server done 2026-12-11: optional `client_uuid` deduped in `sync_dedup` inside the create transaction for transactions, Pay now, record-repeat, receipt/vault uploads, and now asset/allocation/liability/goal/reminder/repeat creates — missing key = old behaviour, so old APKs are unaffected; updates/deletes/status sets are naturally idempotent; app-side outbox kinds for the new creates, plus adjust-by-delta, still pending)
- [ ] [NEW FEATURE] Server clock: sync order uses the server's time, never the phone's (phone clocks drift).
- [ ] [GAP] Recomputed totals: account balances and settlements are recomputed from synced transactions, never synced as numbers, or two devices overwrite each other's totals.
- [ ] [DECISION] Notifications: reminders are scheduled locally on each device, so two phones will both notify. Choose between server push and one device owning the reminders.
- [ ] [NEW FEATURE] First sync and large accounts: page the initial download, show sync progress and status, and recover from a sync interrupted halfway.
- [ ] [NEW FEATURE] Multi-device tests: simulated tests with two devices editing offline and then reconnecting, covering edits, deletes and conflicts.

### Needed to make it reliable in production
- [x] [DECISION] Money precision (decided 2026-12-10): **keep floating point** (SQLite REAL on the phone, MySQL DOUBLE on the server; both are IEEE-754 doubles, so copying between them is lossless, and the earlier worry that MySQL used exact decimals was wrong). Rule: every write and every aggregate is rounded to 2 decimals with `round2` (`mobile/local/money.ts` and `src/shared/validate.ts`, kept identical); adds in SQL use `ROUND(x + ?, 2)`; amount matching uses a `< 0.005` tolerance, never `=`. Not changing to DECIMAL or integer sen: it would touch ~25 columns on both sides, the import/export, every arithmetic site and the JSON wire format of installed apps. Follow-up 1 done: aggregates now rounded on both sides (tax-relief `claimed`, zakat category value, `zakat_due` and per-platform shares, report totals, slice amounts, savings net/invested/kept, history points, zakat paid in year); tests in `test/features/reports.test.ts` and `mobile/local/__tests__/report.test.ts`. Note: per-platform zakat shares are rounded one by one, so they can differ from the category total by a cent. Follow-up 2 (parity tests, device vs server) since added — see the `[~]` parity item below for the coverage still missing.

Suggested order to start (all three done by 2026-12-11): the real-device pass, then the import check on real data, then the money-precision decision.

## Phase 4 - authentication (2026-12-10)

Server mode needs an account; This phone mode never does (no login screen, works offline as before).

**Server** (`src/features/auth/`, gate in `src/shared/auth.ts`):
- Tables `users`, `auth_sessions`, `auth_login_codes`, `auth_failures` (server-only; not part of import/export).
- `GET /api/auth/options` -> `{ registration, email_code }`; `POST /api/auth/register {email, password, device?}` -> 201 `{ token, user }`; `POST /api/auth/login`; `POST /api/auth/code {email}` -> `{ sent: true }` (same answer whether or not the email has an account); `POST /api/auth/code/verify {email, code}`; `GET /api/auth/me`; `POST /api/auth/logout`; `POST /api/auth/logout-others`; `POST /api/auth/password {current_password?, new_password}`.
- Every data router is wrapped in `protect()` in `routes/index.ts`; `currentUserId(ctx)` is the session's user and throws 401 without one (no more "dev-user" default). Open: `/api/auth/*`, `GET /api/zakat/nisab-states` (refresh keeps its admin secret), `/health`.
- Passwords: scrypt (N=16384, r=8, p=1), stored `scrypt$N$r$p$salt$hash`; verified with timingSafeEqual; an unknown email still costs one hash. Probed under scriptc: scryptSync/randomBytes/randomInt/createHmac/timingSafeEqual compile 100% static and match Node byte for byte.
- Session key: 32 random bytes (base64url), only its SHA-256 stored. 90 days, extended on use (written at most once an hour). Changing the password signs out the other sessions.
- Email code: 6 digits, 10 minutes, single use, 5 wrong guesses burn it, at most one per minute and 5 per hour (extra requests answer the same and send nothing). A session opened by code may set a new password without the old one for 15 minutes (the "forgot password" path).
- Throttle: 10 failed sign-ins (password or code) for an email in 15 minutes -> 429 for that email.
- Env: `MAIL_PROVIDER` = `resend` (`RESEND_API_KEY`, needs a verified domain to mail anyone) | `brevo` (`BREVO_API_KEY`, a verified single sender is enough) | `console` (dev: code printed in the server log) | empty (code sign-in off); `MAIL_FROM`; `AUTH_ALLOW_REGISTRATION=0` closes sign-ups; `AUTH_DEV_USER_HEADER=1` (development only) lets a request without a key act as its `x-user-id`, for `scripts/seed*.mjs` and the mobile `*.live` tests. Off by default, so those need it set on the server they talk to.
- Existing `dev-user` rows are left as test data (decision 2026-12-10): a new account starts empty and is filled with "Move data to server".
- Verified: 12 integration tests (`test/features/auth.integration.test.ts`, MariaDB `finance_test` database) + 3 crypto unit tests; `scriptc coverage --fail-on=blockers` 3494/3494 static; native binary exercised over HTTP (401 without key, register, login, wrong password, code by console mailer, verify, me, nisab still open).

**App** (`mobile/local/server-session.ts`, `mobile/services/server-auth.ts`, `mobile/components/server-auth/`):
- The session key is kept in secure storage (not the database, so Drive backup/restore never carries it) and sent as `Authorization: Bearer`. A 401 on a signed-in request drops the key and the sign-in screen comes back; the phone's data is never touched.
- Server mode with no account shows a full-screen sign-in (password, create account, or email code) with "Use this phone's data instead".
- Backup screen: Data server account card (signed in as, change password, sign out, sign out other devices). Move data / Copy to this phone need a sign-in.
- `x-user-id` is sent only when no one is signed in and a dev user is named (`setServerUserId` in live tests, `EXPO_PUBLIC_DATA_USER_ID`).

**Next:** [HOLD] choose and set up the mail provider; Google sign-in later (consent screen in Production with basic scopes only). Real-phone pass done 2026-12-11, all pass.

**Seen while testing (not auth), fixed:** on MariaDB 11.8 `test/features/gaps.integration.test.ts` "ten concurrent adjusts all count" fails with error 1020 (Record has changed since last read), already on commit 141810c. 11.8 turned on innodb_snapshot_isolation; concurrent balance adjusts inside transactions need a retry on 1020 (or a locking read). Fixed: `transaction()` in `src/shared/mysql/client.ts` now reruns the transaction on 1020 or 1213 (up to 8 tries). MySQL 8 never raises 1020, so the live server was not affected.

## Request body size limit (2026-12-10)

`startServer` in `src/shared/http.ts` refuses oversized bodies with 413 before parsing anything. Limits (env, bytes): `MAX_BODY_BYTES` default 4 MB for every route (an import chunk is 500 rows); `MAX_FILE_BODY_BYTES` default 14 MB for `/api/receipts` and `/api/vault` (a 10 MB file is ~13.4 MB as base64; the per-file 10 MB check in `shared/blob.ts` stays). A too-large `Content-Length` is answered at once; a streamed body with no length is cut off when it crosses the limit and nothing is kept in memory past it. The rest of a refused upload is read and thrown away (up to 64 MB, then the connection is dropped) so the client receives the 413 instead of a connection reset. Tests: `test/shared/body-limit.test.ts` (real HTTP server: normal body, over by Content-Length, streamed without length, file route versus ordinary route, server still works after). Checked: `scriptc coverage` 100% static, and the native binary answers 413 for a 5 MB JSON body (declared and chunked) and 401 for a small one. Known at the time: the body was read before the sign-in check, so a signed-out client could still make the server buffer up to 14 MB on the file routes; closed by the next section (401 before reading the body, plus rate limits).

## Rate limits and signed-out uploads (2026-12-10)

In startServer (src/shared/http.ts, limiter in src/shared/rate-limit.ts): fixed-window per client address (socket address, in memory). RATE_LIMIT_PER_MINUTE (default 300, all routes) and AUTH_RATE_LIMIT_PER_MINUTE (default 30, `/api/auth*`); 0 turns one off. Over the limit: 429 with `Retry-After`. The file routes (`/api/receipts`, `/api/vault`) now answer 401 before reading the body when there is no `Authorization` header (skipped when `AUTH_DEV_USER_HEADER=1`), closing the 14 MB buffering gap above. Tests: `test/shared/rate-limit.test.ts`, `test/shared/body-limit.test.ts`. `scriptc coverage` 3618/3618 static (writeHead headers must be literal keys, so no spreads there).

**Restored 2026-12-11:** this had never actually been committed — c078306 added only the tests and these notes, so `src/shared/rate-limit.ts`, the `http.ts` wiring, the config keys and the 401-before-body check were all missing and `tsc`/tests failed. Reimplemented (`RateLimiter` + `clientAddress` in `src/shared/rate-limit.ts`, wired in `startServer`, `RATE_LIMIT_PER_MINUTE`/`AUTH_RATE_LIMIT_PER_MINUTE`/`TRUST_PROXY` in config and `.env.example`); tests pass (rate-limit 4 incl. `clientAddress`, body-limit 8), `scriptc coverage` 3685/3685 static, and a live check on a throwaway instance returned 429 with `Retry-After: 60` after 30 auth hits. `deploy/Caddyfile` likewise does not exist; not recreated (Tailscale for now).

## HTTPS in front of the server (2026-12-10)

The native binary has no TLS, so HTTPS would end at a reverse proxy (e.g. a `deploy/Caddyfile` — no such file exists in the repo and none is planned while Tailscale is used; Caddy would get and renew the certificate itself, 15 MB request cap, 60 s upstream timeout). Steps: a DNS name pointing at the machine, ports 80/443 open, `caddy run --config deploy/Caddyfile`, server started with `TRUST_PROXY=1` and port 3000 closed to the outside, then `EXPO_PUBLIC_API_URL=https://<name>` in the app. `TRUST_PROXY=1` makes the rate limits use the last `x-forwarded-for` entry (the one Caddy appended; earlier ones are client-supplied and ignored), fixing the 'everyone shares the proxy address' problem. Never set it when 3000 is reachable directly. Tests: `clientAddress` in `test/shared/rate-limit.test.ts`. `.env.example` lists `TRUST_PROXY` and the rate limits.

**Not needed for now (2026-12-11):** the phone reaches the server over Tailscale, so no Caddy/public HTTPS is planned. The guidance above is kept only as an option if the server is ever exposed publicly.
