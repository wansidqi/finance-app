#!/usr/bin/env bash
# Runs ON the QNAP NAS over SSH (scp'd there by scripts/deploy/deploy.ps1, next to
# docker-compose.yml, docker-compose.host.yml, .env and the image tar).
# Loads the prebuilt image and brings the stack up with compose (host
# networking via docker-compose.host.yml; IMAGE_TAG/IMAGE_ARCH passed via
# the environment). Never builds on the NAS — the Dockerfile's arm64 path
# cross-compiles via zig on an x86_64 builder (Dockerfile: "arm64 targets
# are cross-compiled on the builder host"), so building here is unsupported.
#
# Usage: deploy-remote.sh <amd64|arm64> <tag>
set -euo pipefail

ARCH="${1:?usage: deploy-remote.sh <amd64|arm64> <tag>}"
TAG="${2:?usage: deploy-remote.sh <amd64|arm64> <tag>}"
cd "$(dirname "$0")"

fail() { echo "ERROR: $*" >&2; exit 1; }

parse_env() { # parse_env KEY -> value from .env (last match) or empty
  [ -f .env ] || return 0
  awk -F= -v k="$1" '$1 == k { sub(/^[^=]*=/, ""); print }' .env | tail -n 1
}

# --- Architecture must match the NAS, before loading anything -------------
host_arch="$(uname -m)"
case "$host_arch" in
  x86_64)          want=amd64 ;;
  aarch64 | arm64) want=arm64 ;;
  *)               want="" ;;
esac
[ "$want" = "$ARCH" ] || fail "image arch '$ARCH' != NAS arch '$host_arch' (expected '$want'). Rebuild with -Arch $want."

# --- Docker / Compose detection --------------------------------------------
DOCKER_BIN="$(command -v docker || command -v qdocker || true)"
if [ -z "$DOCKER_BIN" ] && [ -x /share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker ]; then
  DOCKER_BIN=/share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker
fi
[ -n "$DOCKER_BIN" ] || fail "no docker/qdocker on PATH and no Container Station docker at /share/CACHEDEV1_DATA/.qpkg/container-station/bin/docker on this NAS."

if "$DOCKER_BIN" compose version >/dev/null 2>&1; then
  compose=("$DOCKER_BIN" compose)
elif command -v docker-compose >/dev/null 2>&1; then
  compose=(docker-compose)
elif [ -x "$(dirname "$DOCKER_BIN")/docker-compose" ]; then
  compose=("$(dirname "$DOCKER_BIN")/docker-compose")
else
  fail "neither 'docker compose' plugin nor 'docker-compose' (PATH or next to $DOCKER_BIN) found. Install Container Station / Docker Compose on the NAS first (see README.md)."
fi
COMPOSE_FILES=(-f docker-compose.yml -f docker-compose.host.yml)

# --- Image tar: verify checksum, load, verify architecture -----------------
tar="finance-server-linux-${ARCH}.tar"
[ -f "$tar" ] || fail "$tar not found in $PWD (scp it here first)."
if [ -f "${tar}.sha256" ] && command -v sha256sum >/dev/null 2>&1; then
  sha256sum -c "${tar}.sha256"
fi

"$DOCKER_BIN" load -i "$tar"
img_arch="$("$DOCKER_BIN" image inspect "finance-server:${TAG}" --format '{{.Architecture}}')"
[ "$img_arch" = "$ARCH" ] || fail "loaded image finance-server:${TAG} is ${img_arch}, expected ${ARCH}."

# --- Uploaded .env (same file as on the PC, uploaded as-is) -----------------
[ -f .env ] || fail ".env not found in $PWD. The deploy scripts upload scriptc-backend/.env.production here as .env automatically; manually: scp scriptc-backend/.env.production <NAS>:$PWD/.env"
[ -f docker-compose.yml ] || fail "docker-compose.yml not found in $PWD (scp it here first)."
[ -f docker-compose.host.yml ] || fail "docker-compose.host.yml not found in $PWD (scp it here first)."
chmod 600 .env

# Previous image (for the rollback hint) before compose replaces anything.
prev_image="$("$DOCKER_BIN" inspect finance-server --format '{{.Config.Image}}' 2>/dev/null || true)"
prev_tag="${prev_image##*:}"
[ -n "$prev_tag" ] || prev_tag=latest

files_dir="$(parse_env FILES_HOST_DIR)"
[ -n "$files_dir" ] || files_dir=/share/CACHEDEV1_DATA/appdata/Finance/files
mkdir -p "$files_dir"

app_port="$(parse_env PORT)"; app_port="${app_port:-3000}"

# --- Bring the stack up (prebuilt image only — no build, no pull) ----------
export IMAGE_TAG="$TAG" IMAGE_ARCH="$ARCH"
"${compose[@]}" "${COMPOSE_FILES[@]}" up -d --no-build

# --- Wait for /health, then report -----------------------------------------
# Probe inside the container (exec curl to its own loopback): correct in
# both host and bridge networking, and uses the container's actual PORT.
for _ in $(seq 1 60); do
  if "${compose[@]}" "${COMPOSE_FILES[@]}" exec -T server curl -fsS "http://127.0.0.1:${app_port}/health" >/dev/null 2>&1; then
    echo "Healthy on port ${app_port} after deploying finance-server:${TAG}"
    "${compose[@]}" "${COMPOSE_FILES[@]}" ps
    echo "Rollback if needed (previous image: ${prev_image:-finance-server:latest}):"
    echo "  IMAGE_TAG=${prev_tag} IMAGE_ARCH=${ARCH} ${compose[*]} -f docker-compose.yml -f docker-compose.host.yml up -d --no-build"
    exit 0
  fi
  sleep 2
done

echo "ERROR: server did not become healthy on port ${app_port} within 120s. Last logs:" >&2
"${compose[@]}" "${COMPOSE_FILES[@]}" logs --tail=100 server || true
echo "Rollback (previous image: ${prev_image:-finance-server:latest}):" >&2
echo "  IMAGE_TAG=${prev_tag} IMAGE_ARCH=${ARCH} ${compose[*]} -f docker-compose.yml -f docker-compose.host.yml up -d --no-build" >&2
exit 1
