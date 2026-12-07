import { TabScreen } from "@/components/silver/screen-mode";
import { Liability } from "@/components/liability";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <Liability />
    </TabScreen>
  );
}
