import { PlatformShare, UpdateZakatTrackerRequest, ZakatTrackerDto } from "@/interface/zakat";
import { getStoredLocation } from "../state-location-service";
import { serverGet, serverPut } from "../server-api";

/**
 * Server-mode zakat. The server computes everything (nisab, haul, per-platform split); this only
 * maps its entries onto ZakatTrackerDto. The server has no GPS, so the user's stored state goes
 * in the x-state header.
 */

async function stateHeaders(): Promise<Record<string, string>> {
  try {
    const loc = await getStoredLocation();
    return loc?.state ? { "x-state": loc.state } : {};
  } catch {
    return {};
  }
}

function toDto(e: any): ZakatTrackerDto {
  const platforms: PlatformShare[] = (e.platform_breakdown ?? []).map((p: any) => ({
    platform: String(p.platform),
    value: Number(p.value),
    zakat_due: Number(p.zakat_due),
  }));
  return {
    id: e.id ?? null,
    // The device never wires a user id (always null); the server's is a string.
    user_id: null,
    category: e.category,
    value: Number(e.value),
    status: e.status ?? null,
    created_at: e.created_at ?? null,
    updated_at: e.updated_at ?? null,
    is_tracked: e.is_tracked !== false,
    haul_status: e.haul_status ?? "UNKNOWN",
    nisab: e.nisab === null || e.nisab === undefined ? null : Number(e.nisab),
    nisab_source: e.nisab_source ?? { kind: "unavailable" },
    nisab_reached: e.nisab_reached === null || e.nisab_reached === undefined ? null : Boolean(e.nisab_reached),
    last_paid_date: e.last_paid_date ?? null,
    last_paid_date_hijri: e.last_paid_date_hijri ?? null,
    haul_start_date: e.haul_start_date ?? null,
    next_due_date: e.next_due_date ?? null,
    next_due_date_hijri: e.next_due_date_hijri ?? null,
    zakat_due: Number(e.zakat_due),
    platform_breakdown: platforms,
  };
}

export async function getAllCategories(): Promise<ZakatTrackerDto[]> {
  const entries = await serverGet<any[]>("/api/zakat", { headers: await stateHeaders() });
  return entries.map(toDto);
}

export async function setHaulStart(category: string, isoDate: string): Promise<void> {
  await serverPut("/api/zakat/haul-start", { category: category.toUpperCase(), date: isoDate });
}

export async function upsertTracker(req: UpdateZakatTrackerRequest): Promise<void> {
  const body: Record<string, unknown> = { category: req.category.toUpperCase(), status: req.status };
  if (req.last_paid_date != null) body.last_paid_date = req.last_paid_date;
  await serverPut("/api/zakat/tracker", body);
}
