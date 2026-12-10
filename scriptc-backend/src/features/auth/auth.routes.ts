import { requireUser } from "../../shared/auth";
import { Router } from "../../shared/http";
import * as c from "./auth.controller";

export const authRouter = new Router();

// Open: these are how a session key is obtained.
authRouter.add("GET", "/options", c.options);
authRouter.add("POST", "/register", c.register);
authRouter.add("POST", "/login", c.login);
authRouter.add("POST", "/code", c.requestCode);
authRouter.add("POST", "/code/verify", c.verifyCode);

// Signed in.
authRouter.add("GET", "/me", requireUser(c.me));
authRouter.add("POST", "/logout", requireUser(c.logout));
authRouter.add("POST", "/logout-others", requireUser(c.logoutOthers));
authRouter.add("POST", "/password", requireUser(c.changePassword));
authRouter.add("POST", "/delete-account", requireUser(c.deleteAccount));
