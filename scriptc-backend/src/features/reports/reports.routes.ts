import { Router } from "../../shared/http";
import * as reportsController from "./reports.controller";

export const reportsRouter = new Router();

// Read-only. The calendar comes from the client (X-Tz-Offset header; date is YYYY-MM-DD or "today").
// "zakat-paid" is registered first so it is not read as a period kind.
reportsRouter.add("GET", "/zakat-paid/:year", reportsController.zakatPaid);
reportsRouter.add("GET", "/:kind/:date", reportsController.period);
reportsRouter.add("GET", "/:kind/:date/history/:count", reportsController.history);
