import { existsSync, readFileSync } from "node:fs";

// Reads KEY=VALUE lines from ./.env (the folder the server is started from) into process.env.
// A variable that is already set in the environment wins, so a real environment still overrides the file.
function loadDotEnv(path: string): void {
  if (!existsSync(path)) return;
  const lines = readFileSync(path, "utf8").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    const q = value.charAt(0);
    if (value.length >= 2 && (q === '"' || q === "'") && value.charAt(value.length - 1) === q) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv(".env");

export const config = {
  port: Number(process.env.PORT ?? 3000),
  // Largest request body in bytes. Ordinary JSON requests (one import chunk is 500 rows) and the
  // file routes (receipts, vault: a 10 MB file is ~13.4 MB as base64) have separate limits.
  maxBodyBytes: Number(process.env.MAX_BODY_BYTES ?? 4 * 1024 * 1024),
  maxFileBodyBytes: Number(process.env.MAX_FILE_BODY_BYTES ?? 14 * 1024 * 1024),
  // Receipt/vault bytes live in the object-storage bucket (shared/storage.ts),
  // keyed by storage_key in the DB. fileStorageDir is only the legacy on-disk
  // location the one-time migration script (scripts/migrate-files-to-s3.ts)
  // reads the pre-S3 files from; runtime storage no longer touches it.
  fileStorageDir: process.env.FILE_STORAGE_DIR ?? "data/files",
  // Object storage API: public domain `https://s3.sidqi.me` (the gateway serves
  // its authenticated API there when PUBLIC_API=true) or an admin endpoint
  // (localhost / Tailscale Serve) when the gateway is on the same tailnet.
  s3BaseUrl: (process.env.S3_BASE_URL ?? "https://s3.sidqi.me").replace(/\/+$/, ""),
  s3ApiKey: process.env.S3_API_KEY ?? "",
  // All migrated buckets live under the root `documents` bucket; receipt/vault
  // keys keep their existing `<userId>/<hex>` shape under the `finance/` prefix.
  s3Bucket: process.env.S3_BUCKET ?? "documents",
  s3KeyPrefix: (process.env.S3_KEY_PREFIX ?? "finance").replace(/^\/+|\/+$/g, ""),
  // Per-account cap on stored receipt+vault bytes; 0 = unlimited.
  userFileQuotaBytes: Number(process.env.USER_FILE_QUOTA_BYTES ?? 0),
  // App-layer encryption-at-rest key (shared/crypto-box.ts): 64 hex chars or base64
  // decoding to 32 bytes. Empty = encryption disabled (plaintext, legacy-compatible).
  storeEncryptionKey: process.env.STORE_ENCRYPTION_KEY ?? "",
  // Fixed-window limits per client address (shared/rate-limit.ts). 0 turns one off.
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 300),
  authRateLimitPerMinute: Number(process.env.AUTH_RATE_LIMIT_PER_MINUTE ?? 30),
  // Only behind a trusted reverse proxy: rate limits then key on the last
  // x-forwarded-for entry instead of the socket address. Never set it otherwise.
  trustProxy: process.env.TRUST_PROXY === "1",
  googleAiApiKey: process.env.GOOGLE_AI_API_KEY ?? "",
  // Required for POST /api/zakat/nisab-states/refresh.
  adminRefreshSecret: process.env.ADMIN_REFRESH_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "mysql://root:password@localhost:3306/finance",
  // Shared secret for the dev-only reset endpoints (x-dev-reset-secret header).
  // Empty = disabled. This is the only dev gate: there is no header-trust auth bypass.
  devResetSecret: process.env.DEV_RESET_SECRET ?? "",
  // Set to "0" to stop new accounts being created (existing ones can still sign in).
  authAllowRegistration: process.env.AUTH_ALLOW_REGISTRATION !== "0",
  // Google sign-in: the OAuth web client ID that ID tokens must be issued for
  // (the `aud` claim). Empty = Google sign-in is not configured (POST /api/auth/google 503s).
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  // Email sign-in codes: resend | brevo | console. Legacy settings kept for the
  // (frozen) auth tables; email-code sign-in itself is gone.
  mailProvider: process.env.MAIL_PROVIDER ?? "",
  mailFrom: process.env.MAIL_FROM ?? "",
  resendApiKey: process.env.RESEND_API_KEY ?? "",
  brevoApiKey: process.env.BREVO_API_KEY ?? "",
};
