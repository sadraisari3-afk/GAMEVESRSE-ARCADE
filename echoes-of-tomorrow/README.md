# ECHOES OF TOMORROW — Android build

This folder contains the Android build payload for the Godot 4.3 project.

## Build with GitHub Actions
1. Open the repository's **Actions** tab.
2. Select **ECHOES OF TOMORROW Android APK**.
3. Choose **Run workflow** (a push to this folder also starts a build).
4. When the run finishes successfully, download the **ECHOES-OF-TOMORROW-APK** artifact.
5. Extract the artifact ZIP and install `EchoesOfTomorrow-debug.apk` on an ARM64 Android device.

The APK is a debug-signed test build, not a Play Store release. The source archive is `source.tar.gz.b64`; the workflow restores it, installs Godot 4.3 export templates and Android SDK components, validates/imports the project, and exports the APK.
