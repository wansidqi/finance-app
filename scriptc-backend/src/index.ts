import { config } from "./shared/config";
import { json, Router, startServer } from "./shared/http";
import { runMigrations } from "./shared/migrate";
import { healthPayload } from "./shared/version";
import { apiRouter } from "./routes";
import { startNisabScheduler } from "./features/nisab/nisab.service";

const app = new Router();
// "app" lets the mobile app tell this server apart from anything else answering on the port (auto-discovery).
app.add("GET", "/health", async () => json(healthPayload()));
app.mount("/api", apiRouter);

async function main(): Promise<void> {
  await runMigrations();
  startServer(app, config.port, () => {
    startNisabScheduler();
    if (config.devResetSecret !== "") {
      console.warn("DEV_RESET_SECRET is set: dev reset endpoints are enabled for authenticated callers presenting x-dev-reset-secret.");
    }
    console.log(`listening on :${config.port}`);
  });
}

main().catch((err: unknown) => {
  console.error("startup failed:", err);
  process.exit(1);
});
