# Finance-notifier — architecture & remaining work

Updated 2026-12-12. Migration complete; full history in git (pre-prune at `aa9ee69`).

## Architecture (settled — do not re-decide casually)

- **Server-first always.** Server (MySQL `finance`, production at
  `https://finance-server.sidqi.me`) is source of truth; phone SQLite = mirror + outbox
  queue only. No mode flag/toggle: signed-out is always sign-in-gated, fresh
  accounts auto-activate (`POST /api/import/activate`), seeded cache on-device.
- **Seed/import:** one-time replace push only (2nd = 409); normal flows never
  import. Mirror pull is exact replace. Rescue path for restored datasets only
  (Backup move block, signed-in + unseeded + local data).
- **Account ownership:** outbox rows + mirror stamp carry `userId`. Different
  account sign-in wipes previous local data/ops before pull. Sign-out flushes
  first and is refused while offline ops are pending; prune only when seeded,
  queue empty (pending+failed), and logout server-confirmed.
- **Offline:** reads fall back to mirror (15-min TTL pull, flush-before-pull,
  pull blocked while pending). Queued writes (all creates; reminder/vault
  edits+deletes) sync on reconnect, deduped by `client_uuid` (`sync_dedup`),
  with local→server id remapping. Backup shows Waiting-to-sync + Failed-to-sync.
- **Conflicts:** ops replay in arrival order, re-validated under lock; stale ops
  dead-letter visibly, never corrupt. Cross-device re-entry soft-flagged
  `possible_duplicate` (different `origin_device_id`, same amount/account ≤1h),
  Keep/Delete in list — never hard-rejected.
- **Capture:** server-side only (`POST /api/capture/events`); native queue is the
  offline queue (visibility deferred until online, fingerprint dedup).
- **Auth:** Google-only. Server verifies ID tokens (tokeninfo, audience =
  `GOOGLE_CLIENT_ID`, web client in project `cogent-tract-427403-q8`), links by
  verified email to existing accounts, else creates. Password/OTP endpoints
  removed. Delete-account needs a fresh Google token. Bearer sessions; **no
  header-trust bypass** (`AUTH_DEV_USER_HEADER` must never return). Live suites
  take `LIVE_SESSION_TOKEN`/`LIVE_USER_ID`/`LIVE_USER_EMAIL` env (see
  `mobile/local/live-auth.ts`).
- **Encryption at rest:** receipt/vault objects + selected text columns
  (transaction/asset/goal/liability name/description/note/platform) sealed
  AES-256-GCM app-layer (`enc:v1:` / `ENC1`, HMAC subkeys from
  `STORE_ENCRYPTION_KEY`; unset = plaintext). Amounts/dates stay SQL-visible.
  Key loss = sealed data loss — escrow off-server. No TDE/E2E (see git history).
- **Settings/data notes:** ui_settings server-first (theme/dock/hide-amounts/
  state/tz). Gold: server stores quantity, phone values at BNM price fetched
  ≤1×/day (stale-while-revalidate). Hijri: display recomputed on-device
  (JAKIM-backed), haul projection tabular ±1–2d inherent. Nisab state rates
  server-stored (monthly), Hijri cache phone-only. Timestamps ISO on wire.
  Money = floats + `round2` both sides; schema-drift test guards both schemas.
- **API versioning phase 1:** `/health` advertises `api_version` +
  `min_client_api_version`; app sends `x-api-version`, advisory banner only,
  never rejects missing/old. Bump only on breaking wire changes.
- **Files/access:** bytes in the object-storage gateway's `documents` bucket
  under the `finance/` key prefix (`S3_BASE_URL=https://s3.sidqi.me` with the
  gateway's `PUBLIC_API=true` authenticated API, or a local/Tailscale admin
  endpoint, plus `S3_API_KEY`/`S3_BUCKET`/`S3_KEY_PREFIX`, behind
  `src/shared/storage.ts`; per-user keys, `USER_FILE_QUOTA_BYTES`). All gateway
  buckets are private (portal/API only), and bytes stay ENC1-sealed when
  `STORE_ENCRYPTION_KEY` is set. Legacy on-disk files (`FILE_STORAGE_DIR`) move
  via `scripts/migrate-files-to-s3.ts` (prefix-aware, content-verified). Drive
  backup hidden (`showDriveBackup=false`); server backup = manual export
  download (plaintext JSON — handle like key material). Production is reached
  over HTTPS via Cloudflare (`https://finance-server.sidqi.me`).

## Ops

- Deploy server: `npm run build` in `scriptc-backend/` → writes
  `../releases/scriptc/windows/server.exe` (+ `.sha256` sidecar; all release
  binaries live in repo-root `releases/`, gitignored) → copy it to the server,
  start with cwd `scriptc-backend` (so `./.env` loads), port 3000, verify
  `GET /health`. Kill leftover Gradle daemons before APK rebuilds (EBUSY locks).
- Secrets only in gitignored `.env` files (server DB URL + store key; mobile
  `EXPO_PUBLIC_*` + dev-reset secret) — parse, never print/commit.
- Tests: server suites need `MYSQL_TEST_URL` → throwaway `finance_test`
  (one MariaDB-only `seq_1_to_5000` test fails on MySQL 8 — pre-existing).
  scriptc: literal header keys in `writeHead` only; keep coverage at 100%.

## Remaining (only this)

### Future ops — backups (do last)
- [ ] Full-disk encryption (BitLocker) on the host.
- [ ] Scheduled encrypted backups: DB dump + `finance` bucket objects (already
      ENC1-sealed when the store key is set) to an off-server copy, backup
      private key escrowed off-host separately from the store key; restore drill.

### Phase C — deferred
Revisit only if a second phone edits daily, offline *edits* are required, or
replace-mirror data loss is actually observed.
- [ ] Change tracking: `updated_at`/`deleted_at` tombstones + server cursor.
- [ ] Device-created UUID ids (removes import remapping).
- [ ] Server clock as sync order.
- [ ] Recomputed totals instead of synced numbers.
- [ ] First-sync paging, progress, interrupted-sync recovery.
- [ ] Multi-device offline-edit conflict tests.
