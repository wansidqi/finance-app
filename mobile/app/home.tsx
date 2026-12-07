import { PushedScreen } from "@/components/silver/screen-mode";
import { Asset } from "@/components/asset";

/** Pushed version (opened from More); see constants/destinations.ts. */
export default function Screen() {
  return (
    <PushedScreen>
      <Asset />
    </PushedScreen>
  );
}
