import { Router } from "../../shared/http";
import * as goalsController from "./goals.controller";

export const goalsRouter = new Router();

goalsRouter.add("GET", "/sources", goalsController.listGoalSources);
goalsRouter.add("GET", "/sources/:id", goalsController.getByIdGoalSources);
goalsRouter.add("POST", "/sources", goalsController.createGoalSources);
goalsRouter.add("PATCH", "/sources/:id", goalsController.updateGoalSources);
goalsRouter.add("DELETE", "/sources/:id", goalsController.removeGoalSources);

goalsRouter.add("GET", "/", goalsController.list);
goalsRouter.add("GET", "/:id", goalsController.getById);
goalsRouter.add("POST", "/", goalsController.create);
goalsRouter.add("PATCH", "/:id", goalsController.update);
goalsRouter.add("DELETE", "/:id", goalsController.remove);
