// Request/response handling only — delegates all logic to nisab.service.ts.
import { json } from "../../shared/http";
import type { Ctx, Result } from "../../shared/http";
import { getAllStates, refreshNisabCache } from "./nisab.service";

// GET /api/zakat/nisab-states — always 200. An empty `states` array (nothing
// refreshed yet) is a valid "nothing available" response, not a server error,
// so mobile's fallback tier treats cold and down the same way.
export async function getAllStatesHandler(_ctx: Ctx): Promise<Result> {
  return json({ states: await getAllStates() });
}

// POST /api/zakat/nisab-states/refresh — operator escape hatch, bypassing the
// monthly due-check. Auth is enforced by requireAdminSecret on the route.
export async function refreshHandler(_ctx: Ctx): Promise<Result> {
  try {
    return json(await refreshNisabCache(true));
  } catch (err) {
    return json({ ran: false, reason: err instanceof Error ? err.message : String(err) }, 502);
  }
}
