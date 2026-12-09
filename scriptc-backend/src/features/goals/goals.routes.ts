import { Router } from "../../shared/http";
import * as goalsController from "./goals.controller";

export const goalsRouter = new Router();

// Sources are part of a goal (sent and returned inline), so there is no raw sources CRUD.
goalsRouter.add("GET", "/", goalsController.list);
goalsRouter.add("GET", "/source-options", goalsController.sourceOptions);
goalsRouter.add("POST", "/", goalsController.create);
goalsRouter.add("GET", "/:id", goalsController.getById);
goalsRouter.add("PATCH", "/:id", goalsController.update);
goalsRouter.add("DELETE", "/:id", goalsController.remove);
goalsRouter.add("GET", "/:id/source-options", goalsController.sourceOptionsFor);
goalsRouter.add("POST", "/:id/complete", goalsController.complete);
goalsRouter.add("POST", "/:id/reopen", goalsController.reopen);
goalsRouter.add("POST", "/:id/move", goalsController.move);
