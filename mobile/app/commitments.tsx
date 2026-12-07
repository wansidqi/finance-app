import { PushedScreen } from "@/components/silver/screen-mode";
import { Liability } from "@/components/liability";

/** Pushed version (opened from More); see constants/destinations.ts. */
export default function Screen() {
  return (
    <PushedScreen>
      <Liability />
    </PushedScreen>
  );
}
