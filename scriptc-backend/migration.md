# Finance-notifier — server-first migration: remaining checklist

Updated 2026-12-11. The old completed checklist is retired: everything before this
rewrite (phases 1–4, server gaps, live passes) is done and preserved in git history
(see commit `c6a1199` and earlier). This file now holds only the decisions/context
that must not be re-litigated, plus what is still open.

## Architecture as built (do not re-decide casually)

- **Server-first.** `scriptc-backend` (MySQL `finance`, live on this PC) is the source
  of truth; the phone's SQLite is an offline mirror/cache plus device-local state.
  Single authoritative phone assumption.
- **Seed rules.** Phone→server data move is a one-time overwrite (prune server, copy
  phone; enforced server-side by `data_seed_state`, second replace = 409).
  Server→phone is exact replace. No merge for user-initiated moves.
- **Server-first always (device mode retired, phase 2b complete 2026-12-11).** No
  mode flag/toggle exists: every signed-in install is server-first (seeded cache +
  server `data_seed_state` latch, auto-activated for fresh accounts); signed-out is
  always sign-in-gated. SQLite is mirror (reads) + outbox queue (writes) only.
  Backup shows account management + conditional failed-sync + a rescue-only
  move-data block (signed-in + unseeded + local data); manual copy/upload buttons
  removed (mirror pull is automatic; push/pull machinery stays internal).
- **Account ownership on device.** Outbox rows and the mirror stamp carry the owning
  `userId`. Signing in as a different account wipes the previous account's local
  mirror data + its queued ops before any pull (never two users' data usable at
  once). Sign-out prunes local data only when seeded with an empty outbox (mirror
  regenerable); otherwise data stays locked behind the sign-in gate.
- **Offline.** Reads fall back to the SQLite mirror automatically (refresh throttled
  15 min, flush-before-pull). Queued writes sync on reconnect via `sync_outbox`
  (transaction create, Pay now, record-repeat, receipt/vault create+edit+delete,
  reminder create/edit/delete), deduped server-side by `client_uuid` in
  `sync_dedup` where applicable, with local→server id remapping for dependent ops.
- **Idempotency (server complete 2026-12-11).** Optional `client_uuid` accepted inside
  the create transaction for: transactions, Pay now, record-repeat, receipts, vault,
  asset/allocation/liability/goal/reminder/repeat creates. Missing key = old behaviour.
  Updates/deletes/status-sets are naturally idempotent. Adjust-by-delta stays online-only.
- **Capture is server-side.** In Server mode raw alerts POST to `/api/capture/events`
  (phone parses nothing); the native queue is the offline queue — failed sends stay
  queued, retries dedupe by fingerprint. `GET /capture/log/after/0` = from the beginning.
  Device mode still records locally (`local/capture-recorder.ts`).
- **Settings server-first** via `ui_settings`: hide-amounts, theme, dock slots, state,
  tz offset. Hijri/nisab caches and secure-storage items stay device-local.
- **API versioning phase 1 (advisory).** `GET /health` advertises `api_version` +
  `min_client_api_version` (`src/shared/version.ts`); the app sends `x-api-version`
  everywhere and probes `/health` (update banner only). Nothing is rejected for a
  missing/old header — seeded phones and seed scripts keep working. Bump
  `API_VERSION` only on breaking wire changes; raise the minimum only once a newer
  build exists, keeping recovery routes (health/auth/seed-state/export) reachable.
- **Auth is Bearer-only.** There is NO `AUTH_DEV_USER_HEADER` bypass anywhere — do not
  reintroduce header trust. Live tests register real throwaway accounts
  (`mobile/local/live-auth.ts`). Dev resets are gated by `DEV_RESET_SECRET` +
  `x-dev-reset-secret` header (server `.env` and mobile `EXPO_PUBLIC_DEV_RESET_SECRET`
  hold the same gitignored value — never print or commit it).
- **Files:** receipt/vault bytes live in filesystem object storage behind
  `src/shared/storage.ts` (`FILE_STORAGE_DIR`, default `data/files`;
  `USER_FILE_QUOTA_BYTES`). An S3/MinIO swap later changes only that file. Wire format
  stays base64 JSON.
- **Access:** Tailscale MagicDNS (`rog.tail17f198.ts.net:3000` is the baked default).
  No Caddy/public HTTPS. Rate limiting + body limits are on (429 + `Retry-After`).
- **Drive backup is retired/hidden** behind `showDriveBackup = false` in the Backup
  screen — code untouched underneath; flip the flag to restore.
- **Money:** floats on both sides (SQLite REAL / MySQL DOUBLE), `round2` everywhere.
  Schema changes must update the schema-drift test's expectations on both sides.

## Ops notes

- Live backend: scriptc build outputs `dist/server`; copy it over `dist/server.exe`
  and start that with cwd `scriptc-backend` (it reads `.env` from cwd), port 3000.
  Verify with `GET /health`.
- Live DB credentials live only in the gitignored `scriptc-backend/.env`
  (`DATABASE_URL`) — parse, never print.
- Integration tests: `MYSQL_TEST_URL` pointing at a throwaway `finance_test` DB
  (migrations create the schema). One MariaDB-only test needs a `seq_1_to_5000`
  table when running the full suite on MySQL 8.
- Pre-dedupe safety snapshot (2026-12-11 incident, historical):
  `C:\Users\WAS\AppData\Local\Temp\opencode\finance-pre-dedupe-20261211.sql`.
- scriptc constraint: header objects in `writeHead` must use literal keys, no spreads.
- Mail provider: `[HOLD]` — sign-in codes exist, provider not chosen.

## Remaining checklist

### Waiting on user / external
- [x] Preview APK with the server feature, built locally (2026-12-11:
      `mobile/scripts/build-apk.ps1 -Env preview` -> `releases/preview/preview_v1.0.0.apk`,
      signed with the EAS preview keystore `RSRh8UH4-J` via fetched `credentials.json`).
- [x] Google OAuth sign-in replaces email/password (done 2026-12-12: server verifies
      Google ID tokens via tokeninfo, links by verified email to existing accounts
      with data intact, password/OTP endpoints removed; Web + Android clients in
      project `cogent-tract-427403-q8`, `GOOGLE_CLIENT_ID` wired in server/mobile/EAS envs).
- [x] Genuine bank-alert capture verified on a real device (2026-12-12: real
      Maybank/Touch 'n Go alerts accepted server-side. Offline alerts wait in the
      native queue and post on reconnect — visibility deferred until online, by design).

### Decisions
- [x] Device-mode retirement phase 2b: device branches deleted (remote-only dispatch;
      local bodies survive only as mirror-read fallback + outbox optimistic-apply).
      Chunks: 1 reads collapse, 2 writes collapse (+withLocalExecution deleted),
      3 capture device path deleted, 4 preseed removal (signed-out always gated),
      5 mode-flag deletion + Backup button removal (rescue-only move-data remains).
      Phase 2a: fresh installs gated to sign-in/up, empty accounts auto-activate via
      POST /api/import/activate (idempotent latch flip, nullable source_id migration).
- [x] Sync rule beyond replace for two-way edits — decided 2026-12-12: operations
      replay (not snapshots) flushed in arrival order, re-validated under lock at
      apply time; stale/conflicting ops dead-letter visibly, never corrupt.
      Cross-device impatient re-entry is soft-flagged `possible_duplicate`
      (different `origin_device_id`, same amount/account within 1h) with
      Keep/Delete in the transaction list — never hard-rejected. No field-level
      merge/tombstones (Phase C remains deferred).
- [x] Encryption-at-rest (partial, 2026-12-12): receipt/vault objects sealed
      AES-256-GCM and free-text columns (transaction/asset/goal/liability
      name/description/note/platform) encrypted app-layer via crud, keyed by
      `STORE_ENCRYPTION_KEY` (HMAC-derived per-purpose subkeys; unset = plaintext).
      Amounts/dates stay SQL-visible for aggregates. Not pursued: MySQL TDE
      (Enterprise-only; MariaDB migration unnecessary now) and full E2E (breaks
      server-side reports/zakat). Disk encryption (BitLocker) + encrypted scheduled
      backups remain operator options when hosting moves off this PC.
- [x] Reminder notifications across devices: decided 2026-12-12 — **every device
      signed into the account sends reminder notifications** (duplicates across
      devices accepted). The ownership-election implementation (device registry +
      scheduling gate, also 2026-12-12) was reverted same day at user request.

### Next buildable chunk
- [x] Extend the mobile outbox to asset/allocation/liability/goal/repeat creates
      (done 2026-12-11, with local→server id remap chains incl. goal sources and
      liability pay-from links). Offline queue now covers all creates plus
      reminder/vault edits and deletes. Phase 2b prerequisite cleared.
- [x] Server-mode speed measured from the phone (2026-12-12, Poco F7 over
      Tailscale/LAN): HTTP requests 25–70ms total (connect ~10–16ms, TTFB
      ~25–60ms, MagicDNS lookup 3–7ms); server processing measured 5–40ms
      loopback previously. No optimization indicated at current scale — revisit
      if transaction rows grow into the thousands (list endpoint is unpaginated).

### Accepted / by design (no fix planned)
- [x] Hijri dates in server mode are recomputed on-device (JAKIM-backed formatter,
      server tabular strings only as fallback) — done 2026-12-12.
- [x] Day boundaries follow the phone's `x-today` / `x-tz-offset` (audited 2026-12-12:
      reports already bucket in local space; only server transaction ordering uses
      UTC day, discarded client-side).
- [x] Gold values and account totals recomputed in the app — accepted (phone fetches
      BNM's Kijang Emas price at most once per local day, stale-while-revalidate;
      server stores quantity only for live-gold lines, so app totals are the live ones).
- [x] Reminder due fields computed on the phone's clock (verified 2026-12-12:
      remote mapper recomputes due/overdue against the phone clock; notifications
      schedule locally).
- [x] Server ISO timestamps vs SQLite timestamp format — accepted (internal wire
      formats only; mappers parse both, no user-visible effect).
- [x] Hijri conversion cache stays on the phone (per-phone JAKIM fetch + cache);
      nisab state rates are server-stored (monthly refresh) with a phone cache —
      accepted. Drive backup/restore covers the device only (hidden UI); server
      backup = manual full export download from the Backup screen (added 2026-12-12;
      no scheduled server backups) — accepted. No merge/import item remains:
      server-first flows never import (auto-activate for fresh accounts); the
      one-time replace seed survives only as the rescue path for restored datasets.

### Phase C — deferred (not necessary under the current single-phone model)
Revisit only if a second phone edits daily, offline *edits* (not just creates) are
required, or replace-mirror data loss is actually observed.
- [ ] Change tracking: `updated_at`/`deleted_at` tombstones + server cursor.
- [ ] Device-created UUID ids (removes import remapping).
- [ ] Server clock as sync order.
- [ ] Recomputed totals instead of synced numbers.
- [ ] First-sync paging, progress, interrupted-sync recovery.
- [ ] Multi-device offline-edit conflict tests.
