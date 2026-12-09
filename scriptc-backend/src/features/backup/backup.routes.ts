import { Router } from "../../shared/http";
import * as backupController from "./backup.controller";

export const backupRouter = new Router();

backupRouter.add("GET", "/settings", backupController.getBackupSettings);
backupRouter.add("PUT", "/settings", backupController.putBackupSettings);

backupRouter.add("GET", "/", backupController.list);
backupRouter.add("GET", "/:id", backupController.getById);
backupRouter.add("POST", "/", backupController.create);
backupRouter.add("PATCH", "/:id", backupController.update);
backupRouter.add("DELETE", "/:id", backupController.remove);
