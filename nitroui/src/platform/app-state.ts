import { AppLifecycle } from "app-applifecycle";

/**
 * App foreground/background state over the app-applifecycle Nitro module.
 *
 * The native side reports plain strings ("active" | "background"); this
 * wrapper narrows them to {@link AppStateStatus} and falls back to
 * "active" for anything unexpected, so callers never have to handle an
 * unknown state value.
 */

/** "active" while the app is in the foreground, "background" while it is not. */
export type AppStateStatus = "active" | "background";

function toAppStateStatus(state: string): AppStateStatus {
  return state === "background" ? "background" : "active";
}

/** Current app state, validated against the known status values. */
export function getAppState(): AppStateStatus {
  return toAppStateStatus(AppLifecycle.getState());
}

/**
 * Observes foreground/background transitions while the app is running.
 * Remove the returned subscription when observation is no longer needed.
 */
export function addAppStateListener(
  cb: (state: AppStateStatus) => void,
): { remove(): void } {
  const subscription = AppLifecycle.addOnStateChangeListener((state) => {
    cb(toAppStateStatus(state));
  });
  return {
    remove: () => {
      subscription.remove();
    },
  };
}
