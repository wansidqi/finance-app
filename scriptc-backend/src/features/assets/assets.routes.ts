import { Router } from "../../shared/http";
import * as assetsController from "./assets.controller";

export const assetsRouter = new Router();

// Literal paths first: "/:id" would otherwise capture them.
assetsRouter.add("GET", "/", assetsController.list);
assetsRouter.add("POST", "/", assetsController.create);
assetsRouter.add("PUT", "/order", assetsController.reorder);

assetsRouter.add("GET", "/allocations", assetsController.listAllocations);
assetsRouter.add("POST", "/allocations", assetsController.addAllocation);
assetsRouter.add("POST", "/allocations/move", assetsController.moveBetweenAllocations);
assetsRouter.add("POST", "/allocations/:id/adjust", assetsController.adjustBalance);
assetsRouter.add("PATCH", "/allocations/:id", assetsController.updateAllocation);
assetsRouter.add("DELETE", "/allocations/:id", assetsController.removeAllocation);
assetsRouter.add("POST", "/allocations/:id/default", assetsController.setDefaultAllocation);

assetsRouter.add("GET", "/:id", assetsController.getById);
assetsRouter.add("PATCH", "/:id", assetsController.update);
assetsRouter.add("DELETE", "/:id", assetsController.remove);
assetsRouter.add("GET", "/:id/allocations", assetsController.listAccountAllocations);
assetsRouter.add("GET", "/:id/history", assetsController.history);
assetsRouter.add("POST", "/:id/total", assetsController.setTotal);
