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
- Receipt/vault bytes live in the object-storage bucket (`S3_BUCKET`,
  default `finance`) at `S3_BASE_URL` (default `https://s3.sidqi.me`) using
  `S3_API_KEY` (`src/shared/storage.ts`, `src/shared/config.ts`). Missing
  `S3_API_KEY` fails every file access loudly. `FILE_STORAGE_DIR` is only the
  legacy source directory for `scripts/migrate-files-to-s3.ts`.
- scriptc is pinned by `SCRIPTC_VERSION` in the `Dockerfile` (0.5.2 at
  time of writing). Keep the compiler version and any
  `@scriptc/runtime-*` packs in sync.

## Deploying to the QNAP NAS (guide)

Two paths exist:

- **Preferred — SSH + Compose (one command):** `scripts/deploy/deploy.ps1` builds
  the image on this PC, uploads image + compose files +
  `.env` to the NAS over SSH, loads the image there and creates the
  container with `docker compose` (host networking — see Step 3).
- **Fallback — manual Container Station GUI import:** only if SSH/Compose
  is unavailable on the NAS. The GUI importer needs a legacy image format
  (Appendix A) that the SSH path does not.

Steps 0–3 below are the whole flow in order. The one-command deploy runs
all of them; the manual equivalents are spelled out so each step can be
done (or debugged) by hand.

### Step 0 — Prerequisites

**On this PC**

- WSL2 Ubuntu with Docker Engine + buildx (root):
  `wsl -d Ubuntu -u root -- docker version`.
- PowerShell, OpenSSH `ssh`/`scp`, git. The deploy scripts default their
  NAS target to the `qnapNas` alias in `~/.ssh/config`
  (`HostName`/`User`/`IdentityFile`) — for `deploy.sh` in WSL that means
  WSL's own `~/.ssh/` needs the same alias + key copy
  (`cp /mnt/c/Users/<you>/.ssh/id_ed25519 ~/.ssh/` + `chmod 600`, plus a
  `Host qnapNas` config block); Windows' and WSL's SSH configs are
  separate files. `deploy.sh` fails fast with this hint if its alias
  doesn't resolve; `deploy.ps1` uses the Windows config directly.
- `scriptc-backend/.env.production` exists (create from `.env.example`
  with production values — e.g. copy `.env` and edit `DATABASE_URL` to
  the NAS MySQL account, host `localhost` under host networking). It is
  uploaded **as-is, renamed to `.env`** on the NAS (single source of
  secrets; never commit it, it's gitignored). Note `STORE_ENCRYPTION_KEY`: back it
  up separately from the DB — losing it loses the encrypted values it
  protects. `S3_API_KEY` must be set in `.env.production`; compose pins
  `S3_BUCKET=finance` and `S3_BASE_URL=https://s3.sidqi.me`.

**On the NAS** (verify once over SSH)

- Architecture first — the build arch must match, or the container fails
  at start with `exec /usr/bin/tini: exec format error` (wrong-arch images
  import/load fine):
  ```bash
  uname -m    # x86_64 -> linux/amd64 | aarch64 -> linux/arm64
  ls /share   # confirm the pool name (defaults assume CACHEDEV1_DATA)
  ```
- Container Station installed, and `docker compose version` works over
  SSH (or a standalone `docker-compose`, including
  `/share/CACHEDEV1_DATA/.qpkg/container-station/bin/` — `deploy-remote.sh`
  auto-detects `docker`/`qdocker`/that path).
- Folders exist or will be created by the deploy: deploy dir
  `/share/CACHEDEV1_DATA/appdata/Finance`, data dir
  `/share/CACHEDEV1_DATA/appdata/Finance/files` (the GUI bind-mount path
  `/appdata/Finance/files`). `CACHEDEV1_DATA` is QNAP's default mount
  name for the first storage pool — shares live under it
  (`/share/<POOL>/<share>/…`); File Station/GUI hides the pool prefix.
  `/share/appdata` is usually a symlink to the same folder. If `ls /share`
  shows a different pool mount, use that name instead (via `-RemoteDir`
  for the deploy dir).
- Static IP or DHCP reservation if you address the NAS by LAN IP (or use
  its Tailscale name with Tailscale connected on the PC).
- QuFirewall allows SSH and app port `3000` on the LAN/Tailscale
  interfaces.

**MySQL on the NAS (external, once)**

```sql
CREATE DATABASE finance;
CREATE USER 'finance'@'%' IDENTIFIED BY '<strong-password>';
GRANT ALL PRIVILEGES ON finance.* TO 'finance'@'%';
FLUSH PRIVILEGES;
```

The account host pattern matters (see *DATABASE_URL host choice* below):
in the compose stack's host networking the app connects from the NAS
itself, so `localhost`/`127.0.0.1` in `.env` reaches MySQL on loopback —
MySQL must actually listen there (`ss -ltn | grep 3306` on the NAS). If
MySQL itself runs as a container, its `3306` must be published on the NAS
host for loopback to reach it; `'%'` accepts any source host either way.

### Step 1 — Build the image (arch-matched)

The multi-stage `Dockerfile` compiles `src/index.ts` in a builder stage
(Node 24 + clang; arm64 targets are **cross-compiled** on the x86_64
builder host via zig + `SCRIPTC_TARGET=aarch64-linux-gnu`, no QEMU
emulation of the compile) and ships only the binary in a debian-slim
runtime with `tini`, `curl` (healthcheck), and `ca-certificates`.

```bash
# in WSL2 Ubuntu (this PC's Docker):  wsl -d Ubuntu -u root -- docker ...
docker buildx build --platform linux/<amd64|arm64> \
  -t finance-server:<tag> -t finance-server:latest --load .
docker image inspect finance-server:<tag> --format '{{.Architecture}}'
# must print the NAS arch from Step 0
```

(`<tag>` is the short git SHA in `deploy.ps1`. Register `qemu-aarch64`
binfmt in WSL manually if arm64 runtime-stage `RUN` steps fail with exec
format errors during *build*.)

> No local smoke test: an arm64 image cannot run on this x86 PC without
> QEMU. The deploy's NAS-side `/health` poll (Step 3) is the verification.

**Export for the SSH path:**

```bash
docker save finance-server:<tag> -o releases/docker/finance-server-linux-<arch>.tar
cd releases/docker && sha256sum finance-server-linux-<arch>.tar > finance-server-linux-<arch>.tar.sha256
```

(`releases/` is gitignored — never commit the tar. This modern
`docker save` tar is correct for SSH `docker load`. Do **not** use it for
GUI import — that needs the legacy format in Appendix A.)

### Step 2 — Upload .env and compose files (with the image)

One `scp` from this PC (deploy.ps1 does it; manual equivalent):

```powershell
ssh qnapNas "mkdir -p /share/CACHEDEV1_DATA/appdata/Finance /share/CACHEDEV1_DATA/appdata/Finance/files"
scp scriptc-backend/.env.production qnapNas:/share/CACHEDEV1_DATA/appdata/Finance/.env
scp releases/docker/finance-server-linux-<arch>.tar `
    releases/docker/finance-server-linux-<arch>.tar.sha256 `
    scriptc-backend/docker-compose.yml `
    scriptc-backend/docker-compose.host.yml `
    scriptc-backend/scripts/deploy/deploy-remote.sh `
    qnapNas:/share/CACHEDEV1_DATA/appdata/Finance/
ssh qnapNas "cd /share/CACHEDEV1_DATA/appdata/Finance && chmod 600 .env && ls -l"
```

Rules:

- `.env.production` (PC) is uploaded **as-is** as `.env` on the NAS —
  same content, renamed on upload. Edit the PC `.env.production` only;
  the NAS `.env` is overwritten on every deploy (never edit it
  there). It only ever travels over SSH, is gitignored, and gets
  `chmod 600` on the NAS.
- Compose files likewise refresh from the repo on every deploy.
- The tar + `.sha256` let the NAS verify the upload before loading.

### Step 3 — Deploy (load image + create container)

**First time only:** stop/remove the old GUI-created `finance-server`
container (Container Station, or `docker stop finance-server && docker rm
finance-server` over SSH). It has the same container name, and in host
mode binds port `3000` on the NAS host — compose will fail on conflict
otherwise. The bind-mounted files folder and external MySQL are
untouched.

**One command (does Steps 1–3)** — `arm64` below; substitute `amd64` for an x86_64 NAS. NAS target defaults to the `qnapNas` SSH alias:

```powershell
powershell -File scriptc-backend/scripts/deploy/deploy.ps1 -Arch arm64
```

```bash
bash scriptc-backend/scripts/deploy/deploy.sh --arch arm64
```

Add `-DryRun` / `--dry-run` to only build+export. Other flags (`-RemoteDir`, `-Tag`): see script headers.

**Manual equivalent on the NAS** (in the deploy dir):

```bash
sha256sum -c finance-server-linux-<arch>.tar.sha256
docker load -i finance-server-linux-<arch>.tar        # or qdocker / .qpkg path
IMAGE_TAG=<tag> IMAGE_ARCH=<arch> docker compose \
  -f docker-compose.yml -f docker-compose.host.yml up -d --no-build
```

Resulting container (`deploy-remote.sh` does exactly this, plus arch/
checksum checks and a `/health` poll inside the container):

- image `finance-server:<tag>`, container name `finance-server`
- **host networking** (`docker-compose.host.yml`, matching the manual
  GUI setup's Advanced Settings → Network mode: Host): the app binds
  `PORT` from `.env` (3000) on the NAS host directly, no published ports;
  `localhost` DATABASE_URL reaches NAS MySQL (Step 0). Trade-off: no
  network isolation from the NAS host — acceptable for this single
  first-party binary on a single-purpose NAS.
- volume `/share/CACHEDEV1_DATA/appdata/Finance/files` → `/data/files` (RW)
  — legacy pre-S3 files only (migration source); runtime bytes are in the
  `finance` object-storage bucket, `S3_BUCKET`/`S3_BASE_URL` pinned by compose
- `restart: always` — deliberately **not** the GUI's `Unless Stopped`
  default: QNAP's daemon does not reliably honour `unless-stopped` after
  power loss, and the server must come back after a NAS reboot. (A real
  in-container crash relaunches within seconds; `docker stop`/`kill`
  count as manual intervention and don't auto-restart.)

**Verify after deploy:**

```bash
curl -fsS http://<NAS>:3000/health    # from PC or NAS: ok:true, app=finance-server
curl -s -o /dev/null -w '%{http_code}\n' http://<NAS>:3000/api/assets   # 401 unauthenticated
# on the NAS: docker compose -f docker-compose.yml -f docker-compose.host.yml ps / logs
```

The mobile app needs no change — same server address (`http://<NAS>:3000`
or its Tailscale IP/name).

**Updates:** change code/`.env`, re-run `deploy.ps1` — it builds a new
git-SHA tag, uploads, loads and recreates. Old images stay on the NAS.
**Rollback:** `IMAGE_TAG=<previous-tag> IMAGE_ARCH=<arch> docker compose
-f docker-compose.yml -f docker-compose.host.yml up -d --no-build` in the
deploy dir (deploy-remote.sh prints the exact previous tag).

### Appendix A — Manual Container Station GUI import (fallback only)

Only if SSH/Compose is unavailable. QNAP's GUI importer is old and strict
about tar format — modern `docker save` (OCI layout) and hand-converted
tars both fail with "Invalid File Format"; a legacy `docker-archive`
exported via skopeo works:

```bash
docker save finance-server:<tag> -o /tmp/finance-oci.tar
skopeo copy --override-arch <amd64|arm64> --override-os linux \
  oci-archive:/tmp/finance-oci.tar \
  docker-archive:/tmp/finance-server.tar:finance-server:latest
```

Verify before uploading (`tar -tf` shows flat `<layer>.tar` entries,
per-layer `layer.tar`/`VERSION`/`json`, config `<hash>.json`,
`manifest.json`, `repositories`; layers uncompressed), `docker load`
round-trip it, check `docker image inspect finance-server:latest`
reports the NAS arch, and record size + SHA256 (`sha256sum` /
`certutil -hashfile`) to verify the NAS-side upload. Copy it to
`releases/docker/finance-server-linux-<arch>.tar` (gitignored).

Then in Container Station: Images → Import, create container
`finance-server` with Advanced Settings:

- **Networks:** Custom → Host (same as Step 3), *or* Default (NAT) +
  publish `3000:3000` — bridge mode then requires LAN-IP `DATABASE_URL`
  (below), never `localhost`.
- **Storage:** bind mount host `/appdata/Finance/files` → container
  `/data/files` (RW) — plain share folder, not a Docker-managed volume.
- **Environments:** `S3_BUCKET=finance`, `S3_BASE_URL=https://s3.sidqi.me`,
  `S3_API_KEY=<object-storage key>`, `PORT=3000`, plus every app key from
  `.env` (`DATABASE_URL` etc.).
- **Restart policy:** set `Always` (see Step 3 note on `Unless Stopped`).

Verify `http://<NAS>:3000/health`.

### `DATABASE_URL` host choice

```text
mysql://finance:<password>@<host>:3306/finance
```

- **Compose stack (host networking): `localhost`/`127.0.0.1` is correct
  as-is** — the container shares the NAS network namespace, so it reaches
  the NAS's own MySQL on loopback. This is what `docker-compose.host.yml`
  (loaded by `deploy-remote.sh`) + `deploy.ps1` use; no host rewrite
  needed (your `.env` value passes through unchanged).
- **Manual GUI container (bridge networking): never `localhost`** — that
  is the container itself, not the NAS host (`ECONNREFUSED 127.0.0.1:3306`).
  Use the NAS **LAN IP** (give the NAS a static IP or DHCP reservation).
  No DNS dependency.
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
  `http://<NAS-Tailscale-IP>:3000` — the app port (published in bridge
  mode, bound directly on the NAS host in the compose stack's host mode)
  and the in-container healthcheck (`127.0.0.1` loopback) are unaffected.
  Allow port 3000 in QuFirewall for the Tailscale/LAN interfaces.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `exec format error` on `/usr/bin/tini` | Image arch ≠ NAS arch | Rebuild for `uname -m` arch (Step 1) |
| Import: "Invalid File Format" | OCI-layout or hand-converted tar used with GUI importer | Re-export via skopeo legacy `docker-archive` (Appendix A); SSH `docker load` path needs no conversion |
| `ECONNREFUSED 127.0.0.1:3306` loop | Bridge/GUI container with localhost `DATABASE_URL` (inside a container, localhost is itself) | Set NAS-LAN-IP `DATABASE_URL`, recreate container (compose stack's host mode uses loopback intentionally) |
| `ECONNREFUSED <LAN-IP>:3306` | MySQL not listening there / firewall | Check port, bind address, QuFirewall |
| `Access denied` from MySQL | User host pattern/password | `'finance'@'%'` account (Step 0) |
| Compose up fails: name/port conflict | Old GUI `finance-server` container still exists | Stop/remove it first (Step 3) |
| `docker compose` unknown command on NAS | Compose plugin absent over SSH | Use standalone `docker-compose` (incl. `.qpkg/container-station/bin/` — auto-detected by `deploy-remote.sh`) |
| Vault/receipt file access errors (`S3_API_KEY is not set` / storage 401) | `S3_API_KEY` missing/wrong in `.env` on the NAS | Set the object-storage API key in `.env.production` (Step 2); files themselves live in the `finance` bucket, not the container |
| Vault/receipt files lost on recreate | Pre-migration legacy files only: bind mount points elsewhere | Runtime bytes are in the bucket; legacy `/data/files` mount must match `…/Finance/files` (Step 2/3) until `scripts/migrate-files-to-s3.ts` has run |
