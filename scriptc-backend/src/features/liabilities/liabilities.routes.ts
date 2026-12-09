import { Router } from "../../shared/http";
import * as liabilitiesController from "./liabilities.controller";

export const liabilitiesRouter = new Router();

liabilitiesRouter.add("GET", "/payments", liabilitiesController.listLiabilityPayments);
liabilitiesRouter.add("GET", "/payments/:id", liabilitiesController.getByIdLiabilityPayments);
liabilitiesRouter.add("POST", "/payments", liabilitiesController.createLiabilityPayments);
liabilitiesRouter.add("PATCH", "/payments/:id", liabilitiesController.updateLiabilityPayments);
liabilitiesRouter.add("DELETE", "/payments/:id", liabilitiesController.removeLiabilityPayments);

liabilitiesRouter.add("GET", "/", liabilitiesController.list);
liabilitiesRouter.add("GET", "/:id", liabilitiesController.getById);
liabilitiesRouter.add("POST", "/", liabilitiesController.create);
liabilitiesRouter.add("PATCH", "/:id", liabilitiesController.update);
liabilitiesRouter.add("DELETE", "/:id", liabilitiesController.remove);
