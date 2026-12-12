# Finance backend (scriptc)

TypeScript backend compiled by [scriptc](https://scriptc.dev) to a standalone
native executable. No Node.js runtime in production — Node ≥ 24 is only
needed to install scriptc and run `tsc`/`vitest`.

## Local native build/run

```powershell
npm run dev          # scriptc run src/index.ts (compile + run once; no hot reload)
npm run build        # scriptc build src/index.ts -o dist/server  -> native binary
npm run coverage     # scriptc coverage (must stay 100% static / 0 blockers)
npm run typecheck    # tsc --noEmit
npm test             # vitest
```

Notes:

- Configuration comes from `.env` in the server's working directory plus
  real environment variables (environment wins). See `.env.example`.
- Without `FILE_STORAGE_DIR`, object storage defaults to `data/files`
  **relative to the working directory** (`src/shared/config.ts`).
- scriptc is pinned by `SCRIPTC_VERSION` in the `Dockerfile` (0.5.2 at
  time of writing). Keep the compiler version and any
  `@scriptc/runtime-*` packs in sync.

## Docker image (QNAP NAS)

### 1. Match the NAS architecture first

```bash
uname -m    # x86_64 -> linux/amd64 | aarch64 -> linux/arm64
```

An image built for the wrong architecture imports fine but fails at
container start with `exec /usr/bin/tini: exec format error`.

### 2. Build

The multi-stage `Dockerfile` compiles `src/index.ts` inside a builder stage
(Node 24 + clang; arm64 targets are **cross-compiled** on the builder
host via zig + `SCRIPTC_TARGET=aarch64-linux-gnu`, no QEMU emulation of
the compile) and ships only the binary in a debian-slim runtime with
`tini`, `curl` (healthcheck), and `ca-certificates`.

```bash
docker buildx build --platform linux/amd64 -t finance-server:amd64 --load .
docker buildx build --platform linux/arm64 -t finance-server:arm64 --load .
```

On this Windows machine Docker lives in WSL2 Ubuntu:
`wsl -d Ubuntu -u root -- docker ...` (Docker Engine + buildx there;
register `qemu-aarch64` binfmt manually in WSL if arm64 runtime-stage
`RUN` steps fail with exec format errors during *build*).

### 3. Export in QNAP-compatible format (critical)

QNAP Container Station's importer is old and strict. Format matters:

| Export method | QNAP import | Why |
|---|---|---|
| Modern `docker save` (OCI layout `blobs/sha256/...`) | ❌ Invalid File Format | Container Station predates OCI tar layout |
| Hand-converted tar (classic names, gzip layers, no per-layer metadata) | ❌ Invalid File Format | Importer pre-checks legacy structure strictly |
| **Legacy `docker-archive` via skopeo** | ✅ Works | Real old-style `docker save` layout |

Generate the legacy archive via an OCI intermediate (old skopeo cannot
talk to Docker 29's API directly):

```bash
docker save finance-server:<tag> -o /tmp/finance-oci.tar
skopeo copy --override-arch <amd64|arm64> --override-os linux \
  oci-archive:/tmp/finance-oci.tar \
  docker-archive:/tmp/finance-server.tar:finance-server:latest
```

Verify the structure before uploading (`tar -tf` must show flat
`<layer>.tar` entries, per-layer `layer.tar`/`VERSION`/`json`, config
`<hash>.json`, `manifest.json`, `repositories`; layers uncompressed),
then `docker load` round-trip it and check
`docker image inspect finance-server:latest` reports the NAS arch.
Copy the result to `releases/docker/finance-server-linux-<arch>.tar`
(repo root; `releases/` is gitignored — never commit the tar) and
record its size + SHA256 (`sha256sum` / `certutil -hashfile`) to verify
the NAS-side upload.

### 4. Smoke test before deploying

Run the image against a throwaway MariaDB container on a docker network
and check `GET /health` → `ok:true`, an unauthenticated protected route
→ `401`, and Docker health status `healthy`. A genuine in-container
crash (SIGKILL to the server process) must be relaunched by the restart
policy within seconds; note `docker kill`/`docker stop` count as manual
intervention and intentionally do **not** auto-restart.

## Deploy on QNAP

1. Import the tar: Container Station → Images → Import.
2. NAS MySQL prerequisites (once):
   ```sql
   CREATE DATABASE finance;
   CREATE USER 'finance'@'%' IDENTIFIED BY '<strong-password>';
   GRANT ALL PRIVILEGES ON finance.* TO 'finance'@'%';
   FLUSH PRIVILEGES;
   ```
   The `'%'` matters: it is the MySQL *account host pattern* (allow this
   user from any client host). A container's connection arrives from a
   bridge/LAN/Tailscale source address, never from MySQL `localhost`,
   so a `'finance'@'localhost'`-only account cannot log in from a
   container. `%` is independent of which hostname the app dials.
3. Create the data folder, e.g. shared folder `appdata` →
   `appdata/Finance/files` (one folder per project under `appdata`).
4. Create the container:
   - **Volume:** host `/share/<POOL>/appdata/Finance/files`
     (e.g. `/share/CACHEDEV1_DATA/appdata/Finance/files`) →
     container `/data/files`. This bind mount is the persistent
     object storage (`FILE_STORAGE_DIR=/data/files` is baked into the
     image; the host path is chosen here, never in the Dockerfile).
     Prefer a plain share folder over Docker-managed volumes under
     Container Station's internal data area.
   - **Environment:** `DATABASE_URL` (below). `PORT=3000` is the image
     default.
   - **Port:** `3000:3000`. **Restart policy:** `always` (QNAP's daemon
     does not reliably honour `unless-stopped` after power loss).
5. Verify `http://<NAS>:3000/health`.

### `DATABASE_URL` host choice

```text
mysql://finance:<password>@<host>:3306/finance
```

- **Never `localhost`/`127.0.0.1` inside the container** — that is the
  container itself, not the NAS host (`ECONNREFUSED 127.0.0.1:3306`).
- **Recommended in the NAS container:** the NAS **LAN IP**
  (give the NAS a static IP or DHCP reservation). No DNS dependency.
- **Tailscale MagicDNS name** (e.g.
  `nas-xxxx.tailXXXX.ts.net`): the *same value* can in principle serve
  both a local PC backend and the NAS container, since both then dial
  the same MySQL host — **if** it resolves in both places and MySQL
  listens on all interfaces. Caveat: inside a Docker bridge container,
  DNS resolution goes to Docker's embedded resolver, which may not
  query Tailscale's MagicDNS server, so test first
  (`getent hosts <name>` inside the container). Using different values
  per environment (LAN IP on the NAS, MagicDNS name from a remote PC)
  is normal and safer. The `'%'` account applies either way.
- Clients reaching the *app* over Tailscale use
  `http://<NAS-Tailscale-IP>:3000` — the published port and the
  in-container healthcheck (`127.0.0.1` loopback) are unaffected.
  Allow port 3000 in QuFirewall for the Tailscale/LAN interfaces.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `exec format error` on `/usr/bin/tini` | Image arch ≠ NAS arch | Rebuild for `uname -m` arch (see §1–2) |
| Import: "Invalid File Format" | OCI-layout or hand-converted tar | Re-export via skopeo legacy `docker-archive` (§3) |
| `ECONNREFUSED 127.0.0.1:3306` loop | `DATABASE_URL` missing/localhost in container | Set NAS-LAN-IP `DATABASE_URL`, recreate container |
| `ECONNREFUSED <LAN-IP>:3306` | MySQL not listening there / firewall | Check port, bind address, QuFirewall |
| `Access denied` from MySQL | User host pattern/password | `'finance'@'%'` account (see above) |
