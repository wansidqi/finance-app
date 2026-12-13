import { DeepLinks } from "app-deeplinks";
import { DESTINATIONS } from "@/constants/destinations";

/**
 * Inbound deep links over the app-deeplinks Nitro module
 * (`Modules/DeepLinks`), parsed into navigation targets.
 *
 * Recognised URL forms (both schemes — `zakattracker://` production,
 * `zakattrackerdev://` development, mirroring mobile/app.config.js):
 *
 *   zakattracker://<path>          -> { destinationId }
 *   zakattracker://asset/<id>      -> { assetId }
 *   zakattracker://liability/<id>  -> { liabilityId }
 *
 * `<path>` is a mobile href path without its leading slash
 * ("commitments", "document-vault", …), mapped to a DESTINATIONS id via
 * each destination's `href` field — one entry per DESTINATIONS row:
 * home, activity, commitments->commitment, zakat, goals, reminders,
 * document-vault->vault, tax-relief->tax, theme, backup, reports.
 *
 * One documented exception: "theme-custom" is a mobile stack screen with
 * no DESTINATIONS entry, so it maps to destinationId "theme-custom"
 * verbatim (not a DESTINATIONS id) — the navigation layer must
 * special-case it as the theme sub-screen.
 *
 * Anything else (unknown scheme, unknown path, empty asset/liability id)
 * parses to null. Query strings and fragments are ignored.
 */

export type ParsedDeepLink = {
  destinationId?: string;
  assetId?: string;
  liabilityId?: string;
};

/** Schemes accepted by {@link parseDeepLink} (mobile app.config.js). */
const SCHEMES = ["zakattracker", "zakattrackerdev"] as const;

/** Mobile href path (no leading slash) -> DESTINATIONS id, plus exceptions. */
const PATH_TO_DESTINATION_ID: ReadonlyMap<string, string> = new Map([
  ...DESTINATIONS.map((d) => [d.href.replace(/^\//, ""), d.id] as const),
  // No DESTINATIONS entry (see header comment); kept verbatim on purpose.
  ["theme-custom", "theme-custom"],
]);

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Parses a deep-link URL into a navigation target, or null when the URL
 * is not a recognised zakattracker link.
 */
export function parseDeepLink(url: string): ParsedDeepLink | null {
  const schemeEnd = url.indexOf("://");
  if (schemeEnd <= 0) return null;
  const scheme = url.slice(0, schemeEnd).toLowerCase();
  if (!(SCHEMES as readonly string[]).includes(scheme)) return null;

  const path = url
    .slice(schemeEnd + "://".length)
    .replace(/^\/+/, "")
    .split(/[?#]/, 1)[0]
    .replace(/\/+$/, "");
  if (!path) return null;

  const segments = path.split("/").filter((s) => s.length > 0);
  const [head, ...rest] = segments;

  if (head === "asset" || head === "liability") {
    const id = rest.length > 0 ? safeDecode(rest.join("/")) : "";
    if (!id) return null;
    return head === "asset" ? { assetId: id } : { liabilityId: id };
  }

  const destinationId = PATH_TO_DESTINATION_ID.get(head);
  if (destinationId === undefined || rest.length > 0) return null;
  return { destinationId };
}

/** The deep-link URL the app was launched with, or null on a normal launch. */
export function getInitialDeepLink(): string | null {
  return DeepLinks.getInitialUrl();
}

/**
 * Observes deep-link URLs delivered while the app is running. The launch
 * URL is not replayed here — read it once with {@link getInitialDeepLink}.
 * Remove the returned subscription when observation is no longer needed.
 */
export function addDeepLinkListener(cb: (url: string) => void): { remove(): void } {
  const subscription = DeepLinks.addOnUrlListener(cb);
  return {
    remove: () => {
      subscription.remove();
    },
  };
}
