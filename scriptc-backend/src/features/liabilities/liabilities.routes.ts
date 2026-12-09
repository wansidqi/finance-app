import { Router } from "../../shared/http";
import * as liabilitiesController from "./liabilities.controller";

export const liabilitiesRouter = new Router();

// Payments are read-only: they are written by POST /:id/pay and undone by editing or
// deleting the payment transaction.
liabilitiesRouter.add("GET", "/payments", liabilitiesController.listLiabilityPayments);
liabilitiesRouter.add("GET", "/payments/:id", liabilitiesController.getByIdLiabilityPayments);

liabilitiesRouter.add("GET", "/", liabilitiesController.list);
liabilitiesRouter.add("GET", "/:id", liabilitiesController.getById);
liabilitiesRouter.add("POST", "/", liabilitiesController.create);
liabilitiesRouter.add("PATCH", "/:id", liabilitiesController.update);
liabilitiesRouter.add("DELETE", "/:id", liabilitiesController.remove);
liabilitiesRouter.add("POST", "/:id/pay", liabilitiesController.pay);
liabilitiesRouter.add("POST", "/matches", liabilitiesController.applyMatch);
liabilitiesRouter.add("GET", "/matches/:id", liabilitiesController.matchState);
liabilitiesRouter.add("DELETE", "/matches/:id", liabilitiesController.undoMatch);
