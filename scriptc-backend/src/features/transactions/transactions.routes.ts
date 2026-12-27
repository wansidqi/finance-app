import { Router } from "../../shared/http";
import * as transactionsController from "./transactions.controller";

export const transactionsRouter = new Router();

transactionsRouter.add("GET", "/", transactionsController.list);
transactionsRouter.add("GET", "/recent", transactionsController.listRecent);
transactionsRouter.add("GET", "/:id", transactionsController.getById);
transactionsRouter.add("POST", "/", transactionsController.create);
transactionsRouter.add("POST", "/:id/link", transactionsController.link);
transactionsRouter.add("POST", "/:id/capture", transactionsController.confirmByAlert);
transactionsRouter.add("POST", "/:id/acknowledge", transactionsController.acknowledge);
transactionsRouter.add("PATCH", "/:id", transactionsController.update);
transactionsRouter.add("DELETE", "/:id", transactionsController.remove);
