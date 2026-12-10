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
  googleAiApiKey: process.env.GOOGLE_AI_API_KEY ?? "",
  // Required for POST /api/zakat/nisab-states/refresh.
  adminRefreshSecret: process.env.ADMIN_REFRESH_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "mysql://root:password@localhost:3306/finance",
};
