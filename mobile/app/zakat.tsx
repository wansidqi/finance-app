import { PushedScreen } from "@/components/silver/screen-mode";
import { ZakatTrackerScreen } from "@/components/zakat";

/** Pushed version (opened from More); see constants/destinations.ts. */
export default function Screen() {
  return (
    <PushedScreen>
      <ZakatTrackerScreen />
    </PushedScreen>
  );
}
