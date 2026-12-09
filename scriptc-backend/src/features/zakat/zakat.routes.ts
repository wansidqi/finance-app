import { Router } from "../../shared/http";
import * as zakatController from "./zakat.controller";

export const zakatRouter = new Router();

zakatRouter.add("GET", "/", zakatController.list);
zakatRouter.add("PUT", "/tracker", zakatController.upsertTracker);
zakatRouter.add("PUT", "/haul-start", zakatController.setHaulStart);
