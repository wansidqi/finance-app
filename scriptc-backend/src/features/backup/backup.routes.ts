import { Router } from "../../shared/http";
import * as backupController from "./backup.controller";

export const backupRouter = new Router();

backupRouter.add("GET", "/settings", backupController.getSettings);
backupRouter.add("PUT", "/settings", backupController.putSettings);

// History of backup attempts (metadata only; the file is on Google Drive).
backupRouter.add("GET", "/", backupController.history);
backupRouter.add("POST", "/", backupController.record);
backupRouter.add("DELETE", "/:id", backupController.remove);
