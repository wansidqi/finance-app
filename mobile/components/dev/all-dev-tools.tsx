// The one dev-tools list, same from every screen's wrench: skeleton preview (only
// where the host screen has one — it toggles that screen's own state), sample-data
// seed/wipe, the server seed/reset tools, and the auto-capture test.
import { CaptureTestButton } from "@/components/dev/capture-test-button";
import { SeedButton } from "@/components/dev/seed-button";
import { ServerDevTools } from "@/components/dev/server-dev-tools";
import { SkeletonButton } from "@/components/dev/skeleton-button";
import { WipeButton } from "@/components/dev/wipe-button";

export function AllDevTools({
  skeleton,
}: {
  skeleton?: { active: boolean; onToggle: () => void };
}) {
  return (
    <>
      {skeleton ? <SkeletonButton active={skeleton.active} onToggle={skeleton.onToggle} /> : null}
      <SeedButton />
      <WipeButton />
      <ServerDevTools />
      <CaptureTestButton />
    </>
  );
}
