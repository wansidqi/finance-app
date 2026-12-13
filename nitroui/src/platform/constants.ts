/**
 * expo-constants subset used by the app (`expoConfig.version`,
 * `expoConfig.android.package`, `expoConfig.extra.appVariant`).
 * Values mirror the current nitroui build; keep in step with
 * android/app/build.gradle.kts + ios bundle id when identifiers change
 * (phase 6/7).
 */
const Constants = {
  expoConfig: {
    version: "1.0.0",
    android: { package: "com.lumvyr.zakattracker.nitro" },
    extra: { appVariant: "" },
  },
};

export default Constants;
