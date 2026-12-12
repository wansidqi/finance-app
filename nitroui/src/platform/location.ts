import {
  getCurrentPositionAsync as nativeGetCurrentPositionAsync,
  requestForegroundPermissionsAsync,
  reverseGeocodeAsync,
  type LocationAccuracy,
  type PermissionResponse,
} from "nitro-ui-location";

/**
 * expo-location subset used by the app, over nitro-ui-location (modelled on
 * expo's foreground API). Accuracy is translated from expo's numeric enum
 * to nitro's string union by callers via `Accuracy`.
 */
export const Accuracy = {
  Lowest: 1,
  Low: 2,
  Balanced: 3,
  High: 4,
  Highest: 5,
  BestForNavigation: 6,
} as const;
export type Accuracy = (typeof Accuracy)[keyof typeof Accuracy];

const ACCURACY_MAP: Record<number, LocationAccuracy> = {
  [Accuracy.Lowest]: "lowest",
  [Accuracy.Low]: "low",
  [Accuracy.Balanced]: "balanced",
  [Accuracy.High]: "high",
  [Accuracy.Highest]: "highest",
  [Accuracy.BestForNavigation]: "best-for-navigation",
};

export async function getCurrentPositionAsync(options?: {
  accuracy?: Accuracy;
}): Promise<{ coords: { latitude: number; longitude: number } }> {
  const location = await nativeGetCurrentPositionAsync({
    accuracy: options?.accuracy ? ACCURACY_MAP[options.accuracy] : undefined,
  });
  return { coords: location.coords };
}

export { requestForegroundPermissionsAsync, reverseGeocodeAsync };
export type { PermissionResponse };
