import { TabScreen } from "@/components/silver/screen-mode";
import { TaxReliefScreen } from "@/app/tax-relief";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <TaxReliefScreen />
    </TabScreen>
  );
}
