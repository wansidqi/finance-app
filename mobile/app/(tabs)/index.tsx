import { TabScreen } from "@/components/silver/screen-mode";
import { Asset } from "@/components/asset";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <Asset />
    </TabScreen>
  );
}
