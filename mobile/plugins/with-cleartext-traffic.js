// Lets the app call the data server over plain http:// at a LAN IP address (Android blocks cleartext
// traffic by default in release builds). Applied to the "server" variant only (see app.config.js):
// the other release builds keep Android's default and never need it.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (app) app.$["android:usesCleartextTraffic"] = "true";
    return mod;
  });
};
