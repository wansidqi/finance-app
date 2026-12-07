import { TabScreen } from "@/components/silver/screen-mode";
import { ZakatTrackerScreen } from "@/components/zakat";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <ZakatTrackerScreen />
    </TabScreen>
  );
}
