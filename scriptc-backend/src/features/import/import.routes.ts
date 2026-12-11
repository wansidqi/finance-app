import { Router } from "../../shared/http";
import * as importController from "./import.controller";

export const importRouter = new Router();

importRouter.add("POST", "/", importController.run);
importRouter.add("GET", "/seed-state", importController.seedState);
// Dev-only (404 unless AUTH_DEV_USER_HEADER=1, enforced in the service): wipe this
// account's server data and/or its one-time seed flag so seeding can be retried.
importRouter.add("POST", "/dev-reset-all", importController.devResetAll);
importRouter.add("POST", "/dev-reset-flag", importController.devResetFlag);
