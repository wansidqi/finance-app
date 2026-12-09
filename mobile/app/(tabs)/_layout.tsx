import { Tabs } from "expo-router";
import { useAtomValue } from "jotai";

import { Dock, MORE_TAB } from "@/components/silver/dock";
import { DESTINATIONS, pinnedTabs } from "@/constants/destinations";
import { dockSlotsAtom } from "@/state/dock.state";

/**
 * Every destination has a tab route here; only the three pinned ones
 * (More > Customize tab bar) are shown in the dock. Pinned tabs are listed
 * first, in bar order, so the app opens on the first slot and Android back
 * returns there. The rest are only reachable from the dock once pinned; More
 * opens their pushed versions instead.
 */
export default function TabLayout() {
  const slots = useAtomValue(dockSlotsAtom);
  const pinned = pinnedTabs(slots);
  const order = [...pinned, ...DESTINATIONS.map((d) => d.tab).filter((t) => !pinned.includes(t)), MORE_TAB];

  return (
    <Tabs
      initialRouteName={pinned[0] ?? "index"}
      backBehavior="firstRoute"
      tabBar={(props) => <Dock {...props} />}
      screenOptions={{ headerShown: false }}
    >
      {order.map((name) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  );
}
