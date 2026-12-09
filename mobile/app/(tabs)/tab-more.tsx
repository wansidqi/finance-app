import { MoreScreen } from "@/components/silver/more-screen";
import { TabScreen } from "@/components/silver/screen-mode";

/** The dock's fixed last tab: a page of quick access to everything not pinned to the bar. */
export default function Screen() {
  return (
    <TabScreen>
      <MoreScreen />
    </TabScreen>
  );
}
