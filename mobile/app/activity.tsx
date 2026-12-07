import { PushedScreen } from "@/components/silver/screen-mode";
import { Transactions } from "@/components/transactions";

/** Pushed version (opened from More); see constants/destinations.ts. */
export default function Screen() {
  return (
    <PushedScreen>
      <Transactions />
    </PushedScreen>
  );
}
