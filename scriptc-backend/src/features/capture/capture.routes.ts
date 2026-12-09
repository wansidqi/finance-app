import { Router } from "../../shared/http";
import * as captureController from "./capture.controller";

export const captureRouter = new Router();

captureRouter.add("GET", "/rules", captureController.listCaptureAccountRules);
captureRouter.add("GET", "/rules/:id", captureController.getByIdCaptureAccountRules);
captureRouter.add("POST", "/rules", captureController.createCaptureAccountRules);
captureRouter.add("PATCH", "/rules/:id", captureController.updateCaptureAccountRules);
captureRouter.add("DELETE", "/rules/:id", captureController.removeCaptureAccountRules);

captureRouter.add("GET", "/", captureController.list);
captureRouter.add("GET", "/:id", captureController.getById);
captureRouter.add("POST", "/", captureController.create);
captureRouter.add("PATCH", "/:id", captureController.update);
captureRouter.add("DELETE", "/:id", captureController.remove);
