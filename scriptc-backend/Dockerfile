# syntax=docker/dockerfile:1
# Finance backend (scriptc native binary) — for QNAP NAS via Container Station.
#
# Build (match your NAS CPU: `uname -m` on the NAS -> x86_64 = linux/amd64, aarch64 = linux/arm64):
#   docker buildx build --platform linux/amd64 -t finance-server:latest --load .
#   docker save finance-server:latest -o finance-server.tar
# Then import finance-server.tar in QNAP Container Station (Images > Import)
# and create the container there with env DATABASE_URL (your NAS MySQL),
# PORT (default 3000), S3_API_KEY (object-storage key), S3_BUCKET=finance,
# S3_BASE_URL=https://s3.sidqi.me. Receipt/vault bytes live in that bucket;
# a volume at /data/files only remains for reading the legacy pre-S3 files
# during the one-time migration (scripts/migrate-files-to-s3.ts). Example
# QNAP host path (adjust the pool name segment to your NAS, e.g. via `ls /share`):
#   /share/CACHEDEV1_DATA/appdata/Finance/files -> /data/files
# One folder per project under the appdata share keeps projects separate.
#
# The builder stage compiles src/index.ts to a native Linux ELF with scriptc
# (Node 24 is only needed to install scriptc; clang is the glibc Linux linker).
# arm64 targets are cross-compiled on the builder host via zig +
# SCRIPTC_TARGET=aarch64-linux-gnu (no QEMU emulation of the compile).
# The runtime stage contains only the binary — no Node, no source.

FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS builder

ARG SCRIPTC_VERSION=0.5.2
ARG ZIG_VERSION=0.16.0
# Automatic platform arg: amd64 or arm64 (the target being built).
ARG TARGETARCH

RUN apt-get update \
 && apt-get install -y --no-install-recommends clang ca-certificates curl xz-utils \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /build

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts \
 && npm install -g "scriptc@${SCRIPTC_VERSION}" \
 && scriptc --version

COPY tsconfig.json ./
COPY src ./src

# Native build for amd64. For arm64 targets, cross-compile on the (fast)
# builder host instead of emulating the whole compile: install zig + the
# arm64 runtime pack and use SCRIPTC_TARGET (scriptc cross-compile path).
RUN mkdir -p /out \
 && if [ "$TARGETARCH" = "arm64" ]; then \
      curl -fsSL "https://ziglang.org/download/${ZIG_VERSION}/zig-x86_64-linux-${ZIG_VERSION}.tar.xz" \
        | tar -xJ -C /opt \
      && ln -sf "/opt/zig-x86_64-linux-${ZIG_VERSION}/zig" /usr/local/bin/zig \
      && npm install --no-save "@scriptc/runtime-linux-arm64-gnu@${SCRIPTC_VERSION}" \
      && SCRIPTC_TARGET=aarch64-linux-gnu scriptc build src/index.ts -o /out/server; \
    else \
      scriptc build src/index.ts -o /out/server; \
    fi \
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
# passed when the container is created. Receipt/vault bytes go to the
# object-storage bucket (S3_* env; S3_API_KEY must be supplied at runtime);
# /data/files remains only as the legacy migration volume mount above.
ENV PORT=3000 \
    S3_BASE_URL=https://s3.sidqi.me \
    S3_BUCKET=finance

VOLUME ["/data/files"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/health" >/dev/null || exit 1

STOPSIGNAL SIGTERM

# Runs as root inside the container so a bind-mounted QNAP share is writable
# regardless of share-owner mapping. Harden later with a dedicated UID/GID
# and matching share permissions if desired.
ENTRYPOINT ["/usr/bin/tini", "--", "/server"]
