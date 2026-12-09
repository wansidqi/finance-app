import { Router } from "../../shared/http";
import * as taxReliefController from "./tax-relief.controller";

export const taxReliefRouter = new Router();

taxReliefRouter.add("GET", "/", taxReliefController.list);
taxReliefRouter.add("GET", "/:id", taxReliefController.getById);
taxReliefRouter.add("POST", "/", taxReliefController.create);
taxReliefRouter.add("PATCH", "/:id", taxReliefController.update);
taxReliefRouter.add("DELETE", "/:id", taxReliefController.remove);
