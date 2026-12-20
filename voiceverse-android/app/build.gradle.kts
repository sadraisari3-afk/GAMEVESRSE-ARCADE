plugins {
    id("com.android.application")
}

android {
    namespace = "ai.voiceverse.mobile"
    compileSdk = 35

    defaultConfig {
        applicationId = "ai.voiceverse.mobile"
        minSdk = 24
        targetSdk = 34
        versionCode = 17
        versionName = "1.7"
    }
}