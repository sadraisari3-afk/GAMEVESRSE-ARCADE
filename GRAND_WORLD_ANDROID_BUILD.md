# GRAND WORLD Android build

This repository already contains the GAMEVERSE ARCADE website. GRAND WORLD is kept in its own directory so the existing site is not overwritten.

## Required project layout

The Godot 4.3 project must be committed at:

`GRAND_WORLD_ANDROID_QUALITY/project.godot`

along with `Main.tscn`, `scripts/`, `textures/`, `shaders/`, `audio/`, and `export_presets.cfg`.

## Build

After the complete Godot project is present, open **Actions → Build GRAND WORLD Android APK → Run workflow**. The workflow exports an ARM64 Android APK and uploads it as the `GRAND_WORLD_ANDROID_APK` artifact.

The workflow does not fabricate an APK when the source project is missing. The existing repository currently contains the GAMEVERSE ARCADE site; the GRAND WORLD source archive still needs to be added to the repository before the build can run.
