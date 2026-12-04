import { Tabs } from "expo-router";

import { Dock } from "@/components/silver/dock";

export default function TabLayout() {
  return (
    <Tabs tabBar={(props) => <Dock {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="asset" options={{ title: "Assets" }} />
      <Tabs.Screen name="transactions" options={{ title: "Transactions" }} />
      <Tabs.Screen name="liability" options={{ title: "Liabilities" }} />
      <Tabs.Screen name="document-vault" options={{ title: "Vault" }} />

      {/* Reached from the Home zakat section; not in the dock. href: null
          removes it from the tab bar, not the route. */}
      <Tabs.Screen name="zakat-tracker" options={{ href: null }} />
    </Tabs>
  );
}
