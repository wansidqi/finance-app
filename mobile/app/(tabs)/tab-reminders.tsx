import { TabScreen } from "@/components/silver/screen-mode";
import { Reminders } from "@/components/reminders";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <Reminders />
    </TabScreen>
  );
}
