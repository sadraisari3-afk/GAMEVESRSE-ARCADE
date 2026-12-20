plugins {
    id("com.android.application")
}

android {
    namespace = "ai.voiceverse.mobile"
    compileSdk = 35

    defaultConfig {
        applicationId = "ai.voiceverse.mobile"
        minSdk = 24
        targetSdk = 35
        versionCode = 16
        versionName = "1.6"
    }
}
