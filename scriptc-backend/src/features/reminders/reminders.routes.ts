import { Router } from "../../shared/http";
import * as remindersController from "./reminders.controller";

export const remindersRouter = new Router();

remindersRouter.add("GET", "/notification-settings", remindersController.getReminderNotificationSettings);
remindersRouter.add("PUT", "/notification-settings", remindersController.putReminderNotificationSettings);

remindersRouter.add("GET", "/", remindersController.list);
remindersRouter.add("GET", "/:id", remindersController.getById);
remindersRouter.add("POST", "/", remindersController.create);
remindersRouter.add("PATCH", "/:id", remindersController.update);
remindersRouter.add("DELETE", "/:id", remindersController.remove);
