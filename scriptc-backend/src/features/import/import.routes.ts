import { Router } from "../../shared/http";
import * as importController from "./import.controller";

export const importRouter = new Router();

importRouter.add("POST", "/", importController.run);
importRouter.add("GET", "/seed-state", importController.seedState);
// Idempotent empty-account latch flip (device-mode retirement onboarding). Behind the
// same protect() session auth as every data route; never the dev-reset secret.
importRouter.add("POST", "/activate", importController.activate);
// Dev-only (403 unless DEV_RESET_SECRET is set and presented in x-dev-reset-secret):
// wipe this account's server data and/or its one-time seed flag so seeding can be retried.
importRouter.add("POST", "/dev-reset-all", importController.devResetAll);
importRouter.add("POST", "/dev-reset-flag", importController.devResetFlag);
