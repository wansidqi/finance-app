import { Router } from "../../shared/http";
import * as receiptsController from "./receipts.controller";

export const receiptsRouter = new Router();

// Receipts are only ever listed per transaction (metadata) and fetched one at a time (with bytes).
receiptsRouter.add("GET", "/by-transaction/:id", receiptsController.forTransaction);
receiptsRouter.add("POST", "/", receiptsController.add);
receiptsRouter.add("GET", "/:id", receiptsController.getById);
receiptsRouter.add("DELETE", "/by-transaction/:id", receiptsController.removeForTransaction);
receiptsRouter.add("DELETE", "/:id", receiptsController.remove);
