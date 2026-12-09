// app.json was a static file, but the development and server builds each need their own
// Android package name (distinct from preview/production) so all of them can be
// installed on the same device at once — hence a config function keyed off
// APP_VARIANT (set per build profile in eas.json) instead.
//   (unset)       preview / production   com.lumvyr.zakattracker
//   development   dev client             com.lumvyr.zakattracker.dev
//   server        preview-style build that talks to the data server   com.lumvyr.zakattracker.server
const VARIANT = process.env.APP_VARIANT;
const IS_DEV = VARIANT === "development";
const IS_SERVER = VARIANT === "server";
// DATA_SERVER=1 gives a build (the preview one) the data-source switch and plain-http access without a package of its own.
const HAS_DATA_SERVER = IS_SERVER || process.env.DATA_SERVER === "1";
const SUFFIX = IS_DEV ? ".dev" : IS_SERVER ? ".server" : "";
const BASE_ID = "com.lumvyr.zakattracker";

module.exports = {
  expo: {
    name: IS_DEV ? "Zakat Tracker (Dev)" : IS_SERVER ? "Zakat Tracker (Server)" : "Zakat Tracker",
    slug: "zakat-tracker",
    version: "1.0.0",
    orientation: "portrait",
    icon: "./assets/images/silver-icon.png",
    scheme: IS_DEV ? "zakattrackerdev" : IS_SERVER ? "zakattrackerserver" : "zakattracker",
    userInterfaceStyle: "dark",
    newArchEnabled: true,
    ios: {
      supportsTablet: true,
      bundleIdentifier: BASE_ID + SUFFIX,
      // The server build calls the data server over http at a LAN IP; allow local-network HTTP only.
      ...(HAS_DATA_SERVER ? { infoPlist: { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } } } : {}),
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
      ...(HAS_DATA_SERVER ? ["./plugins/with-cleartext-traffic"] : []),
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
      // Read at runtime (local/data-source.ts) to show the temporary data-source switch.
      appVariant: VARIANT ?? "",
      dataServer: HAS_DATA_SERVER,
      router: {},
      eas: {
        projectId: "677db663-3760-405d-a2ba-ea6a348cc622",
      },
    },
  },
};
