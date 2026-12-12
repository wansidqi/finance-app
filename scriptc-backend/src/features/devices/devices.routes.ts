import { Router } from "../../shared/http";
import * as devicesController from "./devices.controller";

export const devicesRouter = new Router();

devicesRouter.add("POST", "/register", devicesController.registerDevice);
devicesRouter.add("GET", "/", devicesController.listDevices);
devicesRouter.add("POST", "/unregister", devicesController.unregisterDevice);
