// app.json was a static file, but the development build needs its own
// Android package name (distinct from preview/production) so it can be
// installed next to them on the same device — hence a config function keyed
// off APP_VARIANT (set per build profile in eas.json) instead.
//   (unset)       preview / production   com.lumvyr.zakattracker
//   development   dev client             com.lumvyr.zakattracker.dev
// Server mode (the data-source switch in Backup) is available in every build;
// there is no separate server package — each profile bakes its own data-server
// address via EXPO_PUBLIC_DATA_API_URL (eas.json for EAS builds,
// scripts/build-apk.ps1 for local builds): development -> this PC (rog),
// preview/production -> the NAS (nas-nazri-arch). Plain `expo start` bakes
// nothing and uses the development default in local/data-source.ts.
const VARIANT = process.env.APP_VARIANT;
const IS_DEV = VARIANT === "development";
const SUFFIX = IS_DEV ? ".dev" : "";
const BASE_ID = "com.lumvyr.zakattracker";

module.exports = {
  expo: {
    name: IS_DEV ? "Zakat Tracker (Dev)" : "Zakat Tracker",
    slug: "zakat-tracker",
    version: "1.0.0",
    orientation: "portrait",
    icon: "./assets/images/silver-icon.png",
    scheme: IS_DEV ? "zakattrackerdev" : "zakattracker",
    userInterfaceStyle: "dark",
    newArchEnabled: true,
    ios: {
      supportsTablet: true,
      bundleIdentifier: BASE_ID + SUFFIX,
      // Server mode may call the data server over http at a LAN IP in any build; allow local-network HTTP.
      infoPlist: { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } },
    },
    android: {
      adaptiveIcon: {
        backgroundColor: "#061a1e",
        foregroundImage: "./assets/images/silver-adaptive-foreground.png",
        monochromeImage: "./assets/images/silver-adaptive-monochrome.png",
      },
      edgeToEdgeEnabled: true,
      predictiveBackGestureEnabled: false,
      package: BASE_ID + SUFFIX,
    },
    web: {
      output: "static",
      favicon: "./assets/images/silver-icon.png",
    },
    plugins: [
      "expo-router",
      "./plugins/with-cleartext-traffic",
      [
        "expo-splash-screen",
        {
          image: "./assets/images/silver-splash-mark.png",
          imageWidth: 200,
          resizeMode: "contain",
          backgroundColor: "#061a1e",
          dark: {
            backgroundColor: "#061a1e",
          },
        },
      ],
      [
        "expo-notifications",
        {
          icon: "./assets/images/silver-notification.png",
          color: "#2a9aa0",
        },
      ],
      "expo-background-task",
      // Adds the "Log Card Payment" App Intent for the Apple Pay Shortcuts automation.
      "./plugins/with-transaction-capture-ios",
      "expo-sqlite",
      "expo-secure-store",
      "@react-native-google-signin/google-signin",
      [
        "expo-image-picker",
        {
          photosPermission: "Allow Finance App to access your photos to attach receipts.",
          cameraPermission: "Allow Finance App to use your camera to photograph receipts.",
        },
      ],
      [
        "expo-location",
        {
          locationWhenInUsePermission:
            "Allow Finance App to use your location to detect your state, so Zakat nisab can use your state's official rate.",
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    owner: "wansidqi",
    extra: {
      // Informational only (local/data-source.ts appVariant()); the data-source
      // switch is shown in every build regardless.
      appVariant: VARIANT ?? "",
      router: {},
      eas: {
        projectId: "677db663-3760-405d-a2ba-ea6a348cc622",
      },
    },
  },
};
