import { Router } from "../../shared/http";
import * as vaultController from "./vault.controller";

export const vaultRouter = new Router();

vaultRouter.add("GET", "/", vaultController.list);
vaultRouter.add("GET", "/:id/file", vaultController.getFile);
vaultRouter.add("GET", "/:id", vaultController.getById);
vaultRouter.add("POST", "/", vaultController.create);
vaultRouter.add("PUT", "/:id", vaultController.update);
vaultRouter.add("DELETE", "/:id", vaultController.remove);
