#!/usr/bin/env bash
# Build and deploy the finance-server image to the QNAP NAS.
#
# Bash equivalent of scripts/deploy/deploy.ps1 (same steps, same flags semantics):
#   buildx-build for the NAS arch ->
#   docker save + SHA256 into releases/docker/ (verified) -> scp tar + compose files
#   + .env + deploy-remote.sh -> ssh deploy-remote.sh (docker load +
#   compose up on the NAS) -> verify /health.
# Run it in WSL on this PC, or natively on any Linux/macOS host with
# docker + ssh. App config is .env.production next to this script's
# folder (scriptc-backend/.env.production), uploaded AS-IS as .env on
# the NAS (renamed on upload); compose pins S3_BUCKET/S3_BASE_URL
# (S3_API_KEY must be in .env.production), host networking on the NAS
# makes its localhost DATABASE_URL reach NAS MySQL unchanged.
#
# Usage:
#   bash scripts/deploy/deploy.sh --arch arm64                 # full deploy (default NAS alias below)
#   bash scripts/deploy/deploy.sh --arch amd64 --dry-run    # build+export only
#
# Flags:
#   --arch <amd64|arm64>   NAS arch (uname -m: x86_64|aarch64). Default amd64.
#   --tag <tag>            Image tag. Default: short git SHA, else timestamp.
#   --nas-host <target>    SSH target. Default: qnapNas (alias in ~/.ssh/config;
#                          in WSL that config+key must exist here too — see README Step 0).
#   --remote-dir <path>    Deploy dir on NAS. Default (below).
#   --dry-run              Build/export only; print scp/ssh commands.
#   -h, --help             This help.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$(dirname "$(dirname "$SCRIPT_DIR")")"
REPO="$(dirname "$BACKEND")"

ARCH=amd64
TAG=""
NAS_HOST=qnapNas
REMOTE_DIR=/share/CACHEDEV1_DATA/appdata/Finance
DRY_RUN=0

usage() { sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
  case "$1" in
    --arch)       ARCH="${2:?--arch needs a value}"; shift 2 ;;
    --arch=*)     ARCH="${1#*=}"; shift ;;
    --tag)        TAG="${2:?--tag needs a value}"; shift 2 ;;
    --tag=*)      TAG="${1#*=}"; shift ;;
    --nas-host)   NAS_HOST="${2:?--nas-host needs a value}"; shift 2 ;;
    --nas-host=*) NAS_HOST="${1#*=}"; shift ;;
    --remote-dir) REMOTE_DIR="${2:?--remote-dir needs a value}"; shift 2 ;;
    --remote-dir=*) REMOTE_DIR="${1#*=}"; shift ;;
    --dry-run)    DRY_RUN=1; shift ;;
    -h | --help)  usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1 (try --help)" >&2; exit 2 ;;
  esac
done

case "$ARCH" in
  amd64 | arm64) ;;
  *) echo "ERROR: --arch must be amd64 or arm64 (got '$ARCH')" >&2; exit 2 ;;
esac

if [ -z "$TAG" ]; then
  TAG="$(git -C "$REPO" -c safe.directory="$REPO" rev-parse --short HEAD 2>/dev/null || true)"
  [ -n "$TAG" ] || TAG="$(date +%Y%m%d-%H%M%S)"
fi
case "$TAG" in
  *[!A-Za-z0-9._-]* | "" | -* | .*)
    echo "ERROR: invalid --tag '$TAG' (letters, digits, . _ - only)" >&2; exit 2 ;;
esac

echo "Image: finance-server:$TAG (linux/$ARCH)"
if [ -n "$(git -C "$REPO" -c safe.directory="$REPO" status --porcelain -- scriptc-backend 2>/dev/null || true)" ]; then
  echo "WARNING: uncommitted changes under scriptc-backend - the Docker build uses the working tree, not git HEAD." >&2
fi

# --- App config: .env.production as-is (values are never printed) ---------------
ENV_FILE="$BACKEND/.env.production"
[ -f "$ENV_FILE" ] || { echo "ERROR: $ENV_FILE not found - create it from .env.example with production values (e.g. copy .env and edit DATABASE_URL), then rerun." >&2; exit 1; }

parse_env() { # parse_env KEY -> value from .env.production (last match) or empty
  awk -F= -v k="$1" '$1 == k { sub(/^[^=]*=/, ""); print }' "$ENV_FILE" | tail -n 1
}

echo "Read app config from .env.production - will be uploaded as .env on the NAS"
db_url="$(parse_env DATABASE_URL)"
if [ -z "$db_url" ]; then
  [ "$DRY_RUN" = 1 ] && echo "WARNING: DATABASE_URL is missing/empty in .env.production." >&2 \
    || { echo "ERROR: DATABASE_URL is missing/empty in .env.production." >&2; exit 1; }
fi
case "$db_url" in
  *change-me* | *192.0.2.* | *"\<"*)
    if [ "$DRY_RUN" = 1 ]; then
      echo "WARNING: DATABASE_URL in .env.production still contains a placeholder value." >&2
    else
      echo "ERROR: DATABASE_URL in .env.production still contains a placeholder value - set the real credentials in .env.production." >&2; exit 1
    fi ;;
esac
db_host="$(printf '%s' "$db_url" | sed -n 's/.*@\([^:/?#]*\).*/\1/p')"
[ -n "$db_host" ] && echo "DATABASE_URL host: $db_host (kept as-is; NAS host networking reaches NAS MySQL on loopback)"
grep -q '^STORE_ENCRYPTION_KEY=.' "$ENV_FILE" || echo "WARNING: STORE_ENCRYPTION_KEY empty/absent in .env.production: receipt/vault bytes stored plaintext. Set it (openssl rand -hex 32) and back it up separately if you want encryption at rest." >&2
grep -q '^GOOGLE_AI_API_KEY=.' "$ENV_FILE" || echo "WARNING: GOOGLE_AI_API_KEY empty/absent in .env.production: nisab Gemini fallback disabled." >&2
grep -q '^ADMIN_REFRESH_SECRET=.' "$ENV_FILE" || echo "WARNING: ADMIN_REFRESH_SECRET empty/absent in .env.production: POST /api/zakat/nisab-states/refresh disabled." >&2
host_port="$(parse_env PORT)"; host_port="${host_port:-3000}"

# --- Preflight: docker + buildx (fail fast, named errors) ----------------------
command -v docker >/dev/null 2>&1 || { echo "ERROR: docker not found. Run this inside WSL2 Ubuntu (wsl -d Ubuntu) or on a host with Docker + buildx." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "ERROR: Docker daemon not reachable (is the daemon running?)." >&2; exit 1; }
docker version --format 'docker server {{.Server.Version}}' >/dev/null
docker buildx version >/dev/null 2>&1 || { echo "ERROR: docker buildx not available." >&2; exit 1; }
docker buildx version | head -n 1

# --- Build ---------------------------------------------------------------------
(cd "$BACKEND" && docker buildx build --platform "linux/$ARCH" \
  -t "finance-server:$TAG" -t finance-server:latest --load .)
actual_arch="$(docker image inspect "finance-server:$TAG" --format '{{.Architecture}}')"
echo "built finance-server:$TAG arch=$actual_arch"
[ "$actual_arch" = "$ARCH" ] || { echo "ERROR: built arch $actual_arch != $ARCH" >&2; exit 1; }

# (No local smoke test: an arm64 image cannot run on this x86 PC without
# QEMU; the NAS-side health poll in deploy-remote.sh verifies the deploy.)

# --- Export tar + SHA256 to releases/docker/ -------------------------------------
mkdir -p "$REPO/releases/docker"
docker save "finance-server:$TAG" -o "$REPO/releases/docker/finance-server-linux-$ARCH.tar"
(cd "$REPO/releases/docker" \
  && sha256sum "finance-server-linux-$ARCH.tar" > "finance-server-linux-$ARCH.tar.sha256" \
  && sha256sum -c "finance-server-linux-$ARCH.tar.sha256" \
  && ls -lh "finance-server-linux-$ARCH.tar" "finance-server-linux-$ARCH.tar.sha256")
[ -s "$REPO/releases/docker/finance-server-linux-$ARCH.tar" ] || { echo "ERROR: exported tar missing/empty: $REPO/releases/docker/finance-server-linux-$ARCH.tar" >&2; exit 1; }
[ -s "$REPO/releases/docker/finance-server-linux-$ARCH.tar.sha256" ] || { echo "ERROR: exported checksum missing/empty: $REPO/releases/docker/finance-server-linux-$ARCH.tar.sha256" >&2; exit 1; }
echo "Exported: $REPO/releases/docker/finance-server-linux-$ARCH.tar"
printf 'SHA256:   %s\n' "$(cat "$REPO/releases/docker/finance-server-linux-$ARCH.tar.sha256")"

# --- Transfer + deploy on the NAS --------------------------------------------------
nas_display="${NAS_HOST:-<user@NAS>}"
echo "--- Deploy to $nas_display ($REMOTE_DIR) ---"
if [ "$DRY_RUN" = 1 ]; then
  echo "DRY RUN - would run:"
  echo "  ssh $nas_display \"mkdir -p '$REMOTE_DIR'\""
  echo "  scp \"$ENV_FILE\" \"$nas_display:$REMOTE_DIR/.env\""
  echo "  scp \"$REPO/releases/docker/finance-server-linux-$ARCH.tar\" \"$REPO/releases/docker/finance-server-linux-$ARCH.tar.sha256\" \"$BACKEND/docker-compose.yml\" \"$BACKEND/docker-compose.host.yml\" \"$SCRIPT_DIR/deploy-remote.sh\" \"$nas_display:$REMOTE_DIR/\""
  echo "  ssh $nas_display \"bash '$REMOTE_DIR/deploy-remote.sh' $ARCH $TAG\""
  echo "DRY RUN done: image built/exported only - nothing was transferred or deployed."
  exit 0
fi
[ -n "$NAS_HOST" ] || { echo "ERROR: --nas-host must not be empty (default: qnapNas SSH alias from ~/.ssh/config), or pass --dry-run to only build/export." >&2; exit 2; }

# Resolve the SSH target's real hostname (ssh -G does not connect). An
# undefined alias resolves to itself — fail fast with setup instructions
# instead of letting ssh/scp fail cryptically (common in WSL, whose
# ~/.ssh/config is separate from Windows').
resolved_host="$(ssh -G "$NAS_HOST" 2>/dev/null | awk '/^hostname /{print $2; exit}')"
if [ -z "$resolved_host" ] || [ "$resolved_host" = "$(printf '%s' "$NAS_HOST" | tr '[:upper:]' '[:lower:]')" ]; then
  echo "ERROR: SSH target '$NAS_HOST' does not resolve to a real host (undefined ~/.ssh/config alias?)." >&2
  echo "Define the alias in THIS environment's ~/.ssh/config (see README Step 0), or pass --nas-host <user>@<host-or-ip>." >&2
  exit 1
fi

ssh -o BatchMode=yes -o ConnectTimeout=15 "$NAS_HOST" "mkdir -p '$REMOTE_DIR'" \
  || { echo "ERROR: ssh mkdir on $NAS_HOST failed (check NAS reachability, the qnapNas alias in ~/.ssh/config, and key auth). Nothing was uploaded." >&2; exit 1; }
# Env file first, renamed on arrival: .env.production (PC) -> .env (NAS).
scp -o BatchMode=yes -o ConnectTimeout=15 "$ENV_FILE" "$NAS_HOST:$REMOTE_DIR/.env" \
  || { echo "ERROR: scp .env.production -> $NAS_HOST:$REMOTE_DIR/.env failed (see above). Nothing was deployed." >&2; exit 1; }
scp -o BatchMode=yes -o ConnectTimeout=15 "$REPO/releases/docker/finance-server-linux-$ARCH.tar" \
    "$REPO/releases/docker/finance-server-linux-$ARCH.tar.sha256" \
    "$BACKEND/docker-compose.yml" "$BACKEND/docker-compose.host.yml" \
    "$SCRIPT_DIR/deploy-remote.sh" \
    "$NAS_HOST:$REMOTE_DIR/" \
  || { echo "ERROR: scp upload to $NAS_HOST:$REMOTE_DIR/ failed (see above). Nothing was deployed." >&2; exit 1; }
ssh -o BatchMode=yes -o ConnectTimeout=15 "$NAS_HOST" "bash '$REMOTE_DIR/deploy-remote.sh' $ARCH $TAG" \
  || { echo "ERROR: remote deploy failed (see output above; deploy-remote.sh prints the rollback hint). The previous container/image state on the NAS is unchanged except any files just uploaded." >&2; exit 1; }

# --- Verify from this host -------------------------------------------------------------
verify_host="${resolved_host:-${NAS_HOST##*@}}"; verify_host="${verify_host%%:*}"
url="http://${verify_host}:${host_port}/health"
verified=0
for _ in 1 2 3 4 5; do
  if resp="$(curl -fsS "$url" 2>/dev/null)"; then echo "Verified: GET $url -> $resp"; verified=1; break; fi
  sleep 2
done
[ "$verified" = 1 ] || echo "WARNING: deploy succeeded on the NAS (its loopback /health passed), but $url is unreachable from here. Check QuFirewall allows port $host_port on the LAN/Tailscale interface and that the NAS has a static IP or DHCP reservation." >&2

echo "Done. finance-server:$TAG deployed to ${NAS_HOST}:$REMOTE_DIR (port $host_port)."
echo "Rollback on the NAS (in $REMOTE_DIR): IMAGE_TAG=<previous-tag> IMAGE_ARCH=$ARCH docker compose -f docker-compose.yml -f docker-compose.host.yml up -d --no-build (deploy-remote.sh prints the exact previous tag)"
