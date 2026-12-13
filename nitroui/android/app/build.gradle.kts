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
    // Nitro preview package: distinct from the Expo preview's
    // com.lumvyr.zakattracker so both install side by side for comparison.
    // Signed with the SAME EAS keystore as Expo preview (SHA-1
    // 51:84:6B:...:65:1B) via android/signing.properties (gitignored).
    // NOTE: Google Sign-In needs a console client registered for THIS
    // package id + that SHA-1 before it will work in the Nitro build.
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
