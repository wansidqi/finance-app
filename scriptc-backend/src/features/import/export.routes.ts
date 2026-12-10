import { Router } from "../../shared/http";
import * as exportController from "./export.controller";

export const exportRouter = new Router();

exportRouter.add("GET", "/", exportController.run);
