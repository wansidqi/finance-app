import { TabScreen } from "@/components/silver/screen-mode";
import { Goals } from "@/components/goals";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <Goals />
    </TabScreen>
  );
}
