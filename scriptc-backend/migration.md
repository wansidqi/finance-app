# Finance-notifier — server-first architecture & remaining work

Updated 2026-12-12. All migration phases are complete; earlier checklists are
retired to git history (see commit `f92ae86` and earlier). This file keeps only
the built architecture that must not be re-litigated, ops notes, and the two
deferred blocks at the bottom.

## Architecture as built (do not re-decide casually)

- **Server-first always.** `scriptc-backend` (MySQL `finance`, live on this PC) is
  the source of truth; the phone's SQLite is an offline mirror (reads) plus the
  outbox queue (writes). Single authoritative phone assumption. No mode flag or
  toggle exists; signed-out is always sign-in-gated; fresh accounts auto-activate
  (`POST /api/import/activate` latch flip) straight into Server mode.
- **Seed rules.** Phone→server data move is a one-time overwrite (prune server,
  copy phone; second replace = 409), now only reachable as the rescue path for
  restored datasets (signed-in + unseeded + local data). Normal flows never
  import. Server→phone is exact replace via automatic mirror pull. No merge.
- **Account ownership on device.** Outbox rows and the mirror stamp carry the
  owning `userId`. Signing in as a different account wipes the previous account's
  local mirror data + its queued ops before any pull. Sign-out flushes first and
  is *refused* while offline ops are pending; it prunes local data only when the
  account was seeded, the queue (pending + failed) is empty, and the server
  confirmed the logout.
- **Offline.** Reads fall back to the SQLite mirror (refresh throttled 15 min,
  flush-before-pull; pull blocked while ops pending). Queued writes sync on
  reconnect via `sync_outbox` — all creates plus reminder/vault edits+deletes —
  deduped server-side by `client_uuid` in `sync_dedup` where applicable, with
  local→server id remapping for dependent ops (persisted across interrupted
  flushes). Backup shows account management, a conditional "Waiting to sync"
  list, conditional "Failed to sync" (Retry/Discard), and the rescue-only
  move-data block. Manual copy/upload buttons were removed (pull is automatic).
- **Conflict rule (decided 2026-12-12).** Operations replay in server-arrival
  order, re-validated under lock at apply time; stale/conflicting ops dead-letter
  visibly, never corrupt. Cross-device impatient re-entry is soft-flagged
  `possible_duplicate` (different `origin_device_id`, same amount/account within
  1h) with Keep/Delete — never hard-rejected. No field-level merge/tombstones.
- **Capture is server-side.** Raw alerts POST to `/api/capture/events` (phone
  parses nothing in production; the local parser remains dev-test-only). The
  native queue is the offline queue: failed sends stay queued unacked, retries
  dedupe by fingerprint; visibility is deferred until online, by design.
  `GET /capture/log/after/0` = from the beginning.
- **Settings server-first** via `ui_settings`: hide-amounts, theme, dock slots,
  state, tz offset. Hijri conversion cache and secure-storage items stay
  device-local; nisab state rates are server-stored (monthly refresh) with a
  phone cache.
- **Gold/Hijri/timestamps.** Live-gold valuation is phone-side: quantity stored
  server-side, price fetched from BNM Kijang Emas at most once per local day
  (stale-while-revalidate). Hijri display dates are recomputed on-device via the
  JAKIM-backed formatter (server tabular strings as fallback); haul projection
  (`addHijriYear`) remains tabular in both modes (±1–2 days inherent).
  Reminder due fields are recomputed on the phone clock. Server ISO timestamps
  vs SQLite formats are internal only (mappers parse both). Day boundaries use
  the phone's `x-today`/`x-tz-offset`; reports bucket in local space.
- **Notifications.** Every device signed into the account sends payment-reminder
  notifications (duplicates across devices accepted, decided 2026-12-12). Zakat
  notifications likewise local per device.
- **Encryption at rest (partial, 2026-12-12).** Receipt/vault objects sealed
  AES-256-GCM (`ENC1`) and free-text columns (transaction/asset/goal/liability
  name/description/note/platform) encrypted app-layer via crud (`enc:v1:`),
  keyed by `STORE_ENCRYPTION_KEY` with HMAC-derived per-purpose subkeys
  (unset = plaintext). Amounts/dates stay SQL-visible for aggregates. Legacy
  plaintext reads through; writes seal lazily. Key loss = sealed data loss —
  escrow off-server. Not pursued: MySQL TDE (Enterprise-only) and full E2E
  (breaks server-side reports/zakat).
- **API versioning phase 1 (advisory).** `GET /health` advertises `api_version` +
  `min_client_api_version` (`src/shared/version.ts`); the app sends `x-api-version`
  everywhere and probes `/health` (update banner only). Nothing is rejected for a
  missing/old header. Bump `API_VERSION` only on breaking wire changes; raise the
  minimum only once a newer build exists; keep recovery routes reachable.
- **Auth is Google-only (2026-12-12).** Server verifies Google ID tokens
  (tokeninfo; audience = `GOOGLE_CLIENT_ID`, the "Finance Web" client in project
  `cogent-tract-427403-q8`), links by verified email to pre-existing accounts
  (data preserved), else creates. Password/OTP/change-password endpoints are
  removed (404). Delete-account requires a fresh Google token matching the
  account. Bearer sessions only; NO header-trust bypass anywhere — do not
  reintroduce one. Live suites take a pre-minted session via
  `LIVE_SESSION_TOKEN`/`LIVE_USER_ID`/`LIVE_USER_EMAIL` (`mobile/local/live-auth.ts`).
  Dev resets are gated by `DEV_RESET_SECRET` + `x-dev-reset-secret` header
  (server `.env` and mobile `EXPO_PUBLIC_DEV_RESET_SECRET`, same gitignored
  value — never print or commit it).
- **Files:** receipt/vault bytes in filesystem object storage behind
  `src/shared/storage.ts` (`FILE_STORAGE_DIR`, default `data/files`;
  `USER_FILE_QUOTA_BYTES`), sealed at rest when the store key is set. An
  S3/MinIO swap later changes only that file. Wire format stays base64 JSON.
- **Access:** Tailscale MagicDNS (`rog.tail17f198.ts.net:3000` baked default).
  No Caddy/public HTTPS yet. Rate limiting + body limits on (429 + `Retry-After`).
- **Drive backup retired/hidden** behind `showDriveBackup = false` — code
  untouched underneath. Server backup = manual full export download from the
  Backup screen (plaintext JSON file — handle like key material).
- **Money:** floats both sides (SQLite REAL / MySQL DOUBLE), `round2` everywhere.
  Schema changes must update the schema-drift test on both sides.

## Ops notes

- Live backend: scriptc build outputs `dist/server`; copy it over `dist/server.exe`
  and start that with cwd `scriptc-backend` (reads `.env` from cwd), port 3000.
  Stop leftover Gradle/Java daemons before rebuilds (prebuild `--clean` hits
  EBUSY dex locks otherwise). Verify with `GET /health`.
- Credentials live only in gitignored `.env` files (server `DATABASE_URL`,
  `STORE_ENCRYPTION_KEY` escrowed separately off-server) — parse, never print.
- Integration tests: `MYSQL_TEST_URL` → throwaway `finance_test` DB (migrations
  create the schema). One MariaDB-only test needs a `seq_1_to_5000` table when
  running the full suite on MySQL 8 (pre-existing expected failure locally).
- Pre-dedupe safety snapshot (2026-12-11 incident, historical):
  `C:\Users\WAS\AppData\Local\Temp\opencode\finance-pre-dedupe-20261211.sql`.
- scriptc constraint: header objects in `writeHead` must use literal keys, no spreads.

## Future ops — hosting & backups (do last, when hosting moves off this PC)

- [ ] Full-disk encryption (BitLocker) on the host.
- [ ] Scheduled encrypted backups: DB dump + `data/files` → `age`/GPG → off-server
      copy, key escrowed off-host; restore drill.
- [ ] Optional: MariaDB migration for TDE (only if DB-file encryption is wanted
      beyond app-layer sealing + disk encryption).
- [ ] Public hosting: Caddy/HTTPS in front, MySQL bound to localhost only.

## Phase C — deferred (not necessary under the current single-phone model)

Revisit only if a second phone edits daily, offline *edits* (not just creates) are
required, or replace-mirror data loss is actually observed.
- [ ] Change tracking: `updated_at`/`deleted_at` tombstones + server cursor.
- [ ] Device-created UUID ids (removes import remapping).
- [ ] Server clock as sync order.
- [ ] Recomputed totals instead of synced numbers.
- [ ] First-sync paging, progress, interrupted-sync recovery.
- [ ] Multi-device offline-edit conflict tests.
