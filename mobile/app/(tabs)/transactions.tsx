import { TabScreen } from "@/components/silver/screen-mode";
import { Transactions } from "@/components/transactions";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <Transactions />
    </TabScreen>
  );
}
