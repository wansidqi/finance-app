import { Router } from "../../shared/http";
import * as recurringController from "./recurring.controller";

export const recurringRouter = new Router();

// A repeat is a small state machine (record / skip / stop), so there is no raw PATCH/DELETE.
recurringRouter.add("GET", "/", recurringController.list);
recurringRouter.add("GET", "/due", recurringController.due);
recurringRouter.add("GET", "/:id", recurringController.getById);
recurringRouter.add("POST", "/", recurringController.create);
recurringRouter.add("POST", "/:id/record", recurringController.record);
recurringRouter.add("POST", "/:id/skip", recurringController.skip);
recurringRouter.add("POST", "/:id/stop", recurringController.stop);
