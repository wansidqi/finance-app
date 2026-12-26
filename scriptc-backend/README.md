# Finance backend (scriptc)

TypeScript backend compiled by [scriptc](https://scriptc.dev) to a standalone
native executable. No Node.js runtime in production — Node ≥ 24 is only
needed to install scriptc and run `tsc`/`vitest`.

## Local native build/run

```powershell
npm run dev          # scriptc run src/index.ts (compile + run once; no hot reload)
npm run build        # scriptc build src/index.ts -o ../releases/scriptc/windows/server.exe  -> native binary
npm run coverage     # scriptc coverage (must stay 100% static / 0 blockers)
npm run typecheck    # tsc --noEmit
npm test             # vitest
```

Notes:

- Configuration comes from `.env` in the server's working directory plus
  real environment variables (environment wins). See `.env.example`.
- Receipt/vault bytes live in the object-storage gateway at `S3_BASE_URL`
  (default `https://s3.sidqi.me`; the gateway must run with `PUBLIC_API=true`
  so its authenticated API is served on the public host. For local/tailnet-only
  access use `http://127.0.0.1:3001` or the gateway's Tailscale Serve URL),
  bucket `S3_BUCKET` (default `documents`), under key prefix `S3_KEY_PREFIX`
  (default `finance`, giving `documents/finance/<userId>/<hex>`) using the
  admin `S3_API_KEY` (`src/shared/storage.ts`, `src/shared/config.ts`). All
  gateway buckets are private, so reads use the authenticated API. Missing
  `S3_API_KEY` fails every file access loudly. `FILE_STORAGE_DIR` is only the
  legacy source directory for `scripts/migrate-files-to-s3.ts`.
- scriptc is pinned by `SCRIPTC_VERSION` in the `Dockerfile` (0.5.2 at
  time of writing). Keep the compiler version and any
  `@scriptc/runtime-*` packs in sync.

## Deploy

Configuration (`.env` next to the binary/compose file, or real environment
variables): `DATABASE_URL` (MySQL), `PORT` (default 3000), `S3_BASE_URL`
(admin API endpoint, e.g. the gateway's Tailscale Serve URL), `S3_API_KEY`
(required admin key, min 16 chars), `S3_BUCKET` (default `documents`),
`S3_KEY_PREFIX` (default `finance`), `STORE_ENCRYPTION_KEY` (back it up
separately from the DB — losing it loses the encrypted values it protects), and
the optional keys in `.env.example`.
(`.env` / `.env.production` are gitignored; never commit them.)

### Native binary

```powershell
npm run build   # -> ../releases/scriptc/windows/server.exe (repo-root releases/, gitignored)
```

Copy `releases/scriptc/windows/server.exe` to the server and run it with the working directory set to
the folder containing `.env` (the loader reads `./.env`). Verify with
`GET /health` on the configured port.

### Docker

Build for the server's CPU arch (`uname -m`: x86_64 = `linux/amd64`,
aarch64 = `linux/arm64`):

```bash
docker buildx build --platform linux/amd64 -t finance-server:latest --load .
docker save finance-server:latest -o finance-server.tar
```

Ship the tar (or push the image to a registry) to the server, `docker load`
it there, put `.env` next to `docker-compose.yml`, and bring it up:

```bash
docker compose up -d
docker compose ps        # healthy?
curl -fsS http://<server>:3000/health
```

Compose defaults `S3_BASE_URL` to `https://s3.sidqi.me` (gateway
`PUBLIC_API=true`), `S3_BUCKET` to `documents`, and `S3_KEY_PREFIX` to
`finance`; override them in `.env` if needed. Everything else comes from
`.env`.
There are no volumes: MySQL is external (`DATABASE_URL`) and receipt/vault
bytes live in the object-storage bucket.

Point the app at the deployed server by baking `DATA_API_URL` at build time
(`nitroui/.env`, via its gen-env step) or setting `PRODUCTION_SERVER_URL` in
`nitroui/src/local/data-source.ts`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `exec format error` on `/usr/bin/tini` | Image arch ≠ server arch | Rebuild for the server's `uname -m` arch |
| `ECONNREFUSED 127.0.0.1:3306` | `DATABASE_URL` host is `localhost`, but inside a container localhost is the container itself | Point `DATABASE_URL` at a MySQL host reachable from the container (service name, LAN IP, or host networking) |
| `ECONNREFUSED <db-host>:3306` | MySQL not listening there / firewall | Check MySQL is up, listening on that host/port, and reachable from the server |
| `Access denied` from MySQL | User host pattern/password | Grant the account for the connecting host (e.g. `'finance'@'%'`) with the password in `DATABASE_URL` |
| Compose up fails: name/port conflict | An old `finance-server` container (or another process) holds the name/port | Stop/remove it, or change `HOST_PORT` |
| `docker compose` unknown command | Compose plugin absent on the server | Install Docker Compose, or use the standalone `docker-compose` binary |
| Vault/receipt file access errors (`S3_API_KEY is not set` / storage 401) | `S3_API_KEY` missing or wrong in `.env` | Set the object-storage API key (min 16 chars) in `.env`; files themselves live in the `finance` bucket, not the container |
