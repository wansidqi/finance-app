import { Router } from "../../shared/http";
import * as assetsController from "./assets.controller";

export const assetsRouter = new Router();

assetsRouter.add("GET", "/", assetsController.list);
assetsRouter.add("GET", "/:id", assetsController.getById);
assetsRouter.add("POST", "/", assetsController.create);
assetsRouter.add("PATCH", "/:id", assetsController.update);
assetsRouter.add("DELETE", "/:id", assetsController.remove);
