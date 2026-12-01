# GRAND CALCULATOR

A native Android scientific calculator built with Kotlin and Jetpack Compose.

## Highlights
- Portrait-first, touch-friendly Android interface
- Polished dark and light themes
- Live expression preview and animated result changes
- Scientific functions: sin, cos, tan, square root, log and ln
- Parentheses, powers, percentage, pi and previous answer
- DEG/RAD angle mode
- Recent calculations history
- Runs as a regular Android app; no game engine required

## Build
The native Android project is in this folder. GitHub Actions builds a debug APK with the workflow:

`.github/workflows/grand-calculator-android.yml`

Legacy Godot project files are retained in the repository but are not used by the native Android build.
