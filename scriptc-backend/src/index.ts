import { config } from "./shared/config";
import { json, Router, startServer } from "./shared/http";
import { runMigrations } from "./shared/migrate";
import { apiRouter } from "./routes";
import { startNisabScheduler } from "./features/nisab/nisab.service";

const app = new Router();
// "app" lets the mobile app tell this server apart from anything else answering on the port (auto-discovery).
app.add("GET", "/health", async () => json({ ok: true, app: "finance-server" }));
app.mount("/api", apiRouter);

async function main(): Promise<void> {
  await runMigrations();
  startServer(app, config.port, () => {
    startNisabScheduler();
    console.log(`listening on :${config.port}`);
  });
}

main().catch((err: unknown) => {
  console.error("startup failed:", err);
  process.exit(1);
});
