import { requireUser } from "../../shared/auth";
import { Router } from "../../shared/http";
import * as c from "./auth.controller";

export const authRouter = new Router();

// Open: these are how a session key is obtained.
authRouter.add("GET", "/options", c.options);
authRouter.add("POST", "/google", c.signInWithGoogle);

// Signed in.
authRouter.add("GET", "/me", requireUser(c.me));
authRouter.add("POST", "/logout", requireUser(c.logout));
authRouter.add("POST", "/logout-others", requireUser(c.logoutOthers));
authRouter.add("POST", "/delete-account", requireUser(c.deleteAccount));
