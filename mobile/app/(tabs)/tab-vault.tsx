import { TabScreen } from "@/components/silver/screen-mode";
import { DocumentVault } from "@/components/document-vault";

/** Tab version (pinned to the tab bar); see constants/destinations.ts. */
export default function Screen() {
  return (
    <TabScreen>
      <DocumentVault />
    </TabScreen>
  );
}
