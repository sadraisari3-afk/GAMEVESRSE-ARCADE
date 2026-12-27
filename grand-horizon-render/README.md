# GRAND HORIZON — Render Web Prototype 0.1

A separate browser-based 3D open-world starter, kept in its own folder so the existing site and Godot project remain unchanged.

## Features
- Procedurally generated city blocks, roads, sidewalks, street lamps, trees, and a central park with a pond.
- Third-person driving with acceleration, reverse, steering, basic building collision, boost, and wheel rotation.
- Walk mode (press E) and lightweight moving traffic.
- Day/night toggle and clear/rain/snow visual weather modes.
- Keyboard and touchscreen controls.

## Render Static Site settings
- Root Directory: `grand-horizon-render`
- Build Command: leave empty (or `echo static` if the dashboard requires a command)
- Publish Directory: `.`

Three.js is loaded from jsDelivr, so a browser needs an internet connection. The car is a procedural placeholder; replace it with the user's GLB once the model is uploaded directly to chat or supplied through a public direct-file URL.
