import { TabScreen } from "@/components/silver/screen-mode";
import { ThemeScreen } from "@/app/theme";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <ThemeScreen />
    </TabScreen>
  );
}
