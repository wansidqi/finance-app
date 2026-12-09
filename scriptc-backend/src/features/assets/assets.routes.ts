import { Router } from "../../shared/http";
import * as assetsController from "./assets.controller";

export const assetsRouter = new Router();

assetsRouter.add("GET", "/allocations", assetsController.listAssetAllocations);
assetsRouter.add("GET", "/allocations/:id", assetsController.getByIdAssetAllocations);
assetsRouter.add("POST", "/allocations", assetsController.createAssetAllocations);
assetsRouter.add("PATCH", "/allocations/:id", assetsController.updateAssetAllocations);
assetsRouter.add("DELETE", "/allocations/:id", assetsController.removeAssetAllocations);

assetsRouter.add("GET", "/items", assetsController.listAssetItems);
assetsRouter.add("GET", "/items/:id", assetsController.getByIdAssetItems);
assetsRouter.add("POST", "/items", assetsController.createAssetItems);
assetsRouter.add("PATCH", "/items/:id", assetsController.updateAssetItems);
assetsRouter.add("DELETE", "/items/:id", assetsController.removeAssetItems);

assetsRouter.add("GET", "/value-history", assetsController.listAssetValueHistory);
assetsRouter.add("GET", "/value-history/:id", assetsController.getByIdAssetValueHistory);
assetsRouter.add("POST", "/value-history", assetsController.createAssetValueHistory);
assetsRouter.add("PATCH", "/value-history/:id", assetsController.updateAssetValueHistory);
assetsRouter.add("DELETE", "/value-history/:id", assetsController.removeAssetValueHistory);

assetsRouter.add("GET", "/", assetsController.list);
assetsRouter.add("GET", "/:id", assetsController.getById);
assetsRouter.add("POST", "/", assetsController.create);
assetsRouter.add("PATCH", "/:id", assetsController.update);
assetsRouter.add("DELETE", "/:id", assetsController.remove);
