import { Router } from "../../shared/http";
import * as captureController from "./capture.controller";

export const captureRouter = new Router();

captureRouter.add("GET", "/", captureController.list);
captureRouter.add("GET", "/:id", captureController.getById);
captureRouter.add("POST", "/", captureController.create);
captureRouter.add("PATCH", "/:id", captureController.update);
captureRouter.add("DELETE", "/:id", captureController.remove);
