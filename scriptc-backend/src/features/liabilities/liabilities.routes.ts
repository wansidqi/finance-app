import { Router } from "../../shared/http";
import * as liabilitiesController from "./liabilities.controller";

export const liabilitiesRouter = new Router();

liabilitiesRouter.add("GET", "/", liabilitiesController.list);
liabilitiesRouter.add("GET", "/:id", liabilitiesController.getById);
liabilitiesRouter.add("POST", "/", liabilitiesController.create);
liabilitiesRouter.add("PATCH", "/:id", liabilitiesController.update);
liabilitiesRouter.add("DELETE", "/:id", liabilitiesController.remove);
