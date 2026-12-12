# syntax=docker/dockerfile:1
# Finance backend (scriptc native binary) — for QNAP NAS via Container Station.
#
# Build (match your NAS CPU: `uname -m` on the NAS -> x86_64 = linux/amd64, aarch64 = linux/arm64):
#   docker buildx build --platform linux/amd64 -t finance-server:latest --load .
#   docker save finance-server:latest -o finance-server.tar
# Then import finance-server.tar in QNAP Container Station (Images > Import)
# and create the container there with env DATABASE_URL (your NAS MySQL),
# PORT (default 3000), FILE_STORAGE_DIR=/data/files, and a volume mounted
# at /data/files for persistent object storage. Example QNAP host path
# (adjust the pool name segment to your NAS, e.g. via `ls /share`):
#   /share/CACHEDEV1_DATA/appdata/Finance/files -> /data/files
# One folder per project under the appdata share keeps projects separate.
#
# The builder stage compiles src/index.ts to a native Linux ELF with scriptc
# (Node 24 is only needed to install scriptc; clang is the glibc Linux linker).
# The runtime stage contains only the binary — no Node, no source.

FROM node:24-bookworm-slim AS builder

ARG SCRIPTC_VERSION=0.5.2

RUN apt-get update \
 && apt-get install -y --no-install-recommends clang ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /build

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts \
 && npm install -g "scriptc@${SCRIPTC_VERSION}" \
 && scriptc --version

COPY tsconfig.json ./
COPY src ./src

RUN mkdir -p /out \
 && scriptc build src/index.ts -o /out/server \
 && ls -l /out/server

# ---------------------------------------------------------------------------

FROM debian:bookworm-slim

# ca-certificates: outbound TLS (e.g. nisab rate fetches).
# curl: HEALTHCHECK. tini: PID 1 signal forwarding/reaping for the native binary.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /out/server /server

RUN mkdir -p /data/files

# No .env is baked into the image: configuration comes from the environment
# passed when the container is created. FILE_STORAGE_DIR is absolute so object storage
# does not depend on the working directory; /data/files is a volume mount
# point for a persistent QNAP share.
ENV PORT=3000 \
    FILE_STORAGE_DIR=/data/files

VOLUME ["/data/files"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD-SHELL curl -fsS "http://127.0.0.1:${PORT:-3000}/health" >/dev/null || exit 1

STOPSIGNAL SIGTERM

# Runs as root inside the container so a bind-mounted QNAP share is writable
# regardless of share-owner mapping. Harden later with a dedicated UID/GID
# and matching share permissions if desired.
ENTRYPOINT ["/usr/bin/tini", "--", "/server"]
