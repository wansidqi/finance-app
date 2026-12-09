import { Router } from "../../shared/http";
import * as zakatController from "./zakat.controller";

export const zakatRouter = new Router();

zakatRouter.add("GET", "/", zakatController.list);
zakatRouter.add("GET", "/:id", zakatController.getById);
zakatRouter.add("POST", "/", zakatController.create);
zakatRouter.add("PATCH", "/:id", zakatController.update);
zakatRouter.add("DELETE", "/:id", zakatController.remove);
