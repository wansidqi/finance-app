import { Router } from "../../shared/http";
import * as c from "./tax-relief.controller";

export const taxReliefRouter = new Router();

taxReliefRouter.add("GET", "/sync", c.syncState);
taxReliefRouter.add("POST", "/sync/dismiss", c.syncDismiss);
taxReliefRouter.add("GET", "/years/:year/caps", c.caps);
taxReliefRouter.add("PUT", "/years/:year/caps/:key", c.updateCap);
taxReliefRouter.add("GET", "/years/:year/summary", c.summary);
taxReliefRouter.add("GET", "/years/:year/transactions", c.transactions);
taxReliefRouter.add("POST", "/years/:year/sync/check", c.syncCheck);
taxReliefRouter.add("POST", "/years/:year/sync/preview", c.syncPreview);
taxReliefRouter.add("POST", "/years/:year/sync/apply", c.syncApply);
