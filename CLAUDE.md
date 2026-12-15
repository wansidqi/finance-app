# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repo layout

Monorepo, no root package.json/workspace tooling — each top-level app folder is independent with its own dependencies and commands.

- **`nitroui`** — the product ("Zakat Tracker"). The Expo app formerly in `mobile/` was retired on 2026-12-15 after the NitroUI port completed; it is preserved intact on the **`expo-backup`** branch (same commit as main at retirement) and in git history. Its docs were archived to `nitroui/docs/` beforehand.
- **`scriptc-backend`** — active server (own MySQL client + HTTP router, compiled with scriptc). Source of truth for app data, and serves per-state zakat nisab (`GET /api/zakat/nisab-states`, scrape + Gemini AI fallback, cached in MySQL, refreshed on a schedule) at the same address the app uses for data (`EXPO_PUBLIC_DATA_API_URL` / `getServerUrl()`) — the endpoint formerly served by the now-dead `backend-v2` Cloudflare Workers service.
- **`backend`** — legacy Go/Fiber backend from before the app went local-first. Superseded by on-device SQLite for assets/liabilities/zakat, and superseded by `backend-v2` for nisab resolution (see commit `6b922dd`). Not part of the active app's request path; avoid extending it — put new server-side logic in `backend-v2` instead unless told otherwise.

## `mobile` (retired Expo app) — commands

The Expo app was removed from `main` on 2026-12-15; its last complete state is the **`expo-backup`** branch (identical to main at retirement — check it out there if you ever need Expo commands/tests again). Day-to-day commands now live in `nitroui/` (`bun run start`, `bun run typecheck`, `bun run apk:nitro` — see `nitroui/README.md`).

## `backend-v2` — commands

```bash
npm run dev         # wrangler dev (local Cloudflare Workers runtime)
npm run deploy       # wrangler deploy
npm test             # vitest run
npm run typecheck    # tsc --noEmit
```

Secrets (`GOOGLE_AI_API_KEY`, `ADMIN_REFRESH_SECRET`) are never committed — set locally via `.dev.vars` (copy from `.dev.vars.example`) and in prod via `wrangler secret put`.

## `backend` (legacy Go) — commands

```bash
go run cmd/main.go   # or: air (see .air.toml for hot reload)
```

Only touch this if specifically asked to work on the legacy backend.

## Former mobile architecture (archived)

The Expo app's architecture (local-first `expo-sqlite` source of truth, `local/*-service.ts` → `services/*.ts` → `state/*.tsx` → `app/` routes → `components/`, nisab resolution via scriptc-backend with static fallback, AES-256-encrypted Drive backups) is preserved in full on the **`expo-backup`** branch and summarized in `nitroui/docs/mobile-README.md`. The NitroUI app mirrors that layering under `nitroui/src/` (`local/`, `services/`, `state/`, `screens/`, `components/`) — see `nitroui/README.md` and `nitroui/MIGRATION_PLAN.md` for the current architecture and port notes.

## `backend-v2` architecture

Feature-folder Hono app: `src/index.ts` is a thin wrapper (HTTP fetch handler + the `scheduled()` cron handler for the monthly nisab refresh); `src/routes/index.ts` is the *only* place that mounts feature routers onto the app — don't call `app.route()` elsewhere. Each feature (currently just `nisab`) is self-contained under `src/features/<name>/` with `.controller`/`.service`/`.model`/`.routes` files. `refreshNisabCache` (in `nisab.service.ts`) is idempotent per calendar month — both the cron trigger and any manual/admin-triggered refresh call the same function, which checks `isRefreshDueThisMonth` itself before hitting Gemini, so redundant triggers don't cause redundant API calls.

## Key docs worth reading before large changes

- `nitroui/docs/mobile-README.md` — mobile product overview, tech stack, what's shipped (archived from `mobile/README.md`)
- `nitroui/env.md` (moved from `mobile/env.md` 2026-12-15) — Android/iOS package IDs, keystores, SHA-1s, Google OAuth client setup per build profile; read this before touching build/signing/Google Sign-In config, it documents real footguns already hit (e.g. don't put `APP_VARIANT` in `.env`). Nitro signing credentials now live in `nitroui/android/signing/` (gitignored)
- `nitroui/docs/SCRAPING.md` — per-state nisab source status and sourcing notes (archived from `mobile/local/SCRAPING.md`)
- `nitroui/docs/plan.md`, `nitroui/docs/pages.md` — mobile-era planning/spec notes (large files; grep rather than reading in full)
