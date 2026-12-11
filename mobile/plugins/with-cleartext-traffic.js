// Lets the app call the data server over plain http:// at a LAN IP address (Android blocks cleartext
// traffic by default in release builds). Applied to every build (see app.config.js): server mode
// can be enabled in any build and may point at a plain-http LAN address.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (app) app.$["android:usesCleartextTraffic"] = "true";
    return mod;
  });
};
