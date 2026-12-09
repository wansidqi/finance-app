import { Router } from "../../shared/http";
import * as goalsController from "./goals.controller";

export const goalsRouter = new Router();

goalsRouter.add("GET", "/", goalsController.list);
goalsRouter.add("GET", "/:id", goalsController.getById);
goalsRouter.add("POST", "/", goalsController.create);
goalsRouter.add("PATCH", "/:id", goalsController.update);
goalsRouter.add("DELETE", "/:id", goalsController.remove);
