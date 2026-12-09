import { Router } from "../../shared/http";
import { requireAdminSecret } from "../../shared/middleware/admin-auth";
import { getAllStatesHandler, refreshHandler } from "./nisab.controller";

export const nisabRouter = new Router();

// Mounted at /api/zakat (see routes/index.ts) to keep the exact paths mobile
// already calls against backend-v2.
nisabRouter.add("GET", "/nisab-states", getAllStatesHandler);
nisabRouter.add("POST", "/nisab-states/refresh", requireAdminSecret(refreshHandler));
