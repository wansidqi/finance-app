import { Router } from "../../shared/http";
import * as c from "./capture.controller";

export const captureRouter = new Router();

captureRouter.add("POST", "/events", c.ingest);
captureRouter.add("GET", "/accounts", c.accounts);
captureRouter.add("GET", "/accounts/:id/rules", c.accountRules);
captureRouter.add("POST", "/suggest", c.suggest);
captureRouter.add("GET", "/rules", c.listRules);
captureRouter.add("POST", "/rules/learn", c.learn);
captureRouter.add("DELETE", "/rules/:id", c.removeRule);
captureRouter.add("POST", "/link-waiting", c.linkWaiting);
captureRouter.add("GET", "/log/last-id", c.lastLogId);
captureRouter.add("GET", "/log/after/:id", c.logAfter);
captureRouter.add("POST", "/log/prune", c.prune);
