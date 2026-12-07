import { Reports } from "@/components/reports";
import { PushedScreen } from "@/components/silver/screen-mode";

/** Pushed version (opened from More); see constants/destinations.ts. */
export default function Screen() {
  return (
    <PushedScreen>
      <Reports />
    </PushedScreen>
  );
}
