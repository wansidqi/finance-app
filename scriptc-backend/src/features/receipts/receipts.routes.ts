import { Router } from "../../shared/http";
import * as receiptsController from "./receipts.controller";

export const receiptsRouter = new Router();

receiptsRouter.add("GET", "/", receiptsController.list);
receiptsRouter.add("GET", "/:id", receiptsController.getById);
receiptsRouter.add("POST", "/", receiptsController.create);
receiptsRouter.add("PATCH", "/:id", receiptsController.update);
receiptsRouter.add("DELETE", "/:id", receiptsController.remove);
