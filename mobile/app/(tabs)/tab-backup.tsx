import { TabScreen } from "@/components/silver/screen-mode";
import { Backup } from "@/components/backup";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <Backup />
    </TabScreen>
  );
}
