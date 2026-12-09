import { Router } from "../../shared/http";
import * as uiSettingsController from "./ui-settings.controller";

export const uiSettingsRouter = new Router();

uiSettingsRouter.add("GET", "/", uiSettingsController.list);
uiSettingsRouter.add("GET", "/:id", uiSettingsController.getById);
uiSettingsRouter.add("POST", "/", uiSettingsController.create);
uiSettingsRouter.add("PATCH", "/:id", uiSettingsController.update);
uiSettingsRouter.add("DELETE", "/:id", uiSettingsController.remove);
