import { Router } from "../../shared/http";
import * as uiSettingsController from "./ui-settings.controller";

export const uiSettingsRouter = new Router();

uiSettingsRouter.add("GET", "/", uiSettingsController.getSettings);
uiSettingsRouter.add("PUT", "/", uiSettingsController.putSettings);
