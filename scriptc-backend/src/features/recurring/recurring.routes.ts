import { Router } from "../../shared/http";
import * as recurringController from "./recurring.controller";

export const recurringRouter = new Router();

recurringRouter.add("GET", "/", recurringController.list);
recurringRouter.add("GET", "/:id", recurringController.getById);
recurringRouter.add("POST", "/", recurringController.create);
recurringRouter.add("PATCH", "/:id", recurringController.update);
recurringRouter.add("DELETE", "/:id", recurringController.remove);
