// TEMPORARY dev-only toggle that forces a screen to show its loading skeleton. Renders nothing in release builds.
import { DevToolRow } from "@/components/dev/dev-tools";

export function SkeletonButton({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  if (!__DEV__) return null;
  return (
    <DevToolRow
      icon={active ? "eye-off-outline" : "albums-outline"}
      label={active ? "Hide skeleton preview" : "Show skeleton preview"}
      description="Replace this screen with its loading skeleton"
      onPress={onToggle}
    />
  );
}
