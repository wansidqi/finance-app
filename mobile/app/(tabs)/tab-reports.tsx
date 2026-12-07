import { Reports } from "@/components/reports";
import { TabScreen } from "@/components/silver/screen-mode";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <Reports />
    </TabScreen>
  );
}
