import java.util.Properties

plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("com.margelo.nitroui")
}

android {
  namespace = "com.lumvyr.zakattracker"
  compileSdk = 36
  ndkVersion = "29.0.14206865"
  defaultConfig {
    // Permanent Nitro identity (decided 2026-12-13): Nitro ships as its own
    // independent package, side-by-side with Expo — NOT an in-place upgrade
    // over it. Existing users migrate by installing this build and signing
    // in (server-first sync; verified on device). Signed with the SAME EAS
    // keystore as Expo preview (SHA-1 51:84:6B:...:65:1B) via
    // android/signing.properties (gitignored) for release.
    // NOTE: Google Sign-In needs a console client for this package id +
    // signing SHA-1; the `.nitro` one was registered 2026-12-14 (see
    // MIGRATION_PLAN's top progress log and README "Prerequisites" §6).
    // Without it, Credential Manager reports a cancellation and the app shows
    // "Google sign-in was cancelled." — not a real user cancel.
    // Debug builds only appeared to work by restoring a stored session.
    applicationId = "com.lumvyr.zakattracker.nitro"
    minSdk = 26
    targetSdk = 36
    versionCode = 1
    versionName = "1.0.0"
  }
  signingConfigs {
    getByName("debug") {
      storeFile = file("debug.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
    // Release signing from android/signing.properties (gitignored, local
    // only): storeFile/storePassword/keyAlias/keyPassword. Falls back to
    // the debug keystore when the file is absent (e.g. CI without secrets).
    val signingProps = Properties()
    val signingFile = rootProject.file("signing.properties")
    if (signingFile.exists()) {
      signingFile.inputStream().use { signingProps.load(it) }
    }
    if (signingProps.getProperty("storeFile") != null) {
      create("release") {
        storeFile = file(signingProps.getProperty("storeFile"))
        storePassword = signingProps.getProperty("storePassword")
        keyAlias = signingProps.getProperty("keyAlias")
        keyPassword = signingProps.getProperty("keyPassword")
      }
    } else {
      create("release") {
        storeFile = file("debug.keystore")
        storePassword = "android"
        keyAlias = "androiddebugkey"
        keyPassword = "android"
      }
    }
  }
  buildTypes {
    getByName("debug") {
      signingConfig = signingConfigs.getByName("debug")
      // Two installable identities, both pointing at the production data
      // server (see scripts/build-apk.ps1 + README.md):
      //   release  com.lumvyr.zakattracker.nitro      preview release APK
      //   debug    com.lumvyr.zakattracker.nitro.dev  dev client, side by side
      // The debug label override lives in src/debug/res/values/strings.xml.
      // NOTE: Google Sign-In for the .dev package needs its own Android OAuth
      // client (package id + debug.keystore SHA-1) in the console project.
      applicationIdSuffix = ".dev"
      versionNameSuffix = "-dev"
    }
    getByName("release") {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
      signingConfig = signingConfigs.getByName("release")
      // Release ships arm64 only (real devices); x86_64 stays debug-only
      // for the emulator. Halves release C++ compile time.
      ndk { abiFilters += listOf("arm64-v8a") }
    }
  }
}

dependencies {
  val runtime = project(":runtime")
  implementation(runtime)
}
