// Adds LogCardPaymentIntent.swift to the iOS app target at prebuild.
//
// App Intents are discovered from the app's own target, so the intent can't
// live in the transaction-capture native module (a separate static pod). The
// module itself only reads the queue the intent writes.
const fs = require("fs");
const path = require("path");
const { IOSConfig } = require("expo/config-plugins");

module.exports = function withTransactionCaptureIos(config) {
  return IOSConfig.XcodeProjectFile.withBuildSourceFile(config, {
    filePath: "LogCardPaymentIntent.swift",
    contents: fs.readFileSync(path.join(__dirname, "ios", "LogCardPaymentIntent.swift"), "utf8"),
    overwrite: true,
  });
};
