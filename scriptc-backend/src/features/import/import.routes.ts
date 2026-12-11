import { Router } from "../../shared/http";
import * as importController from "./import.controller";

export const importRouter = new Router();

importRouter.add("POST", "/", importController.run);
importRouter.add("GET", "/seed-state", importController.seedState);
