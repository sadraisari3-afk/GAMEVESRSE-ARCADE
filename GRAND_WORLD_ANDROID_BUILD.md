# GRAND WORLD Android build

This repository already contains the GAMEVERSE ARCADE website. GRAND WORLD is kept in its own directory so the existing site is not overwritten.

## Add the project source

Upload the conversation file `GRAND_WORLD_ANDROID_FULL_GRAPHICS.zip` to the repository root. The archive already contains the complete `GRAND_WORLD_ANDROID_QUALITY/` Godot project folder. Alternatively, upload that extracted folder directly.

## Build

After the ZIP or project folder is committed, open **Actions → Build GRAND WORLD Android APK → Run workflow**. The workflow exports an ARM64 Android APK and uploads it as the `GRAND_WORLD_ANDROID_APK` artifact.

The workflow checks for the real project files and stops with an explicit error if the source is missing; it does not fabricate an APK.
