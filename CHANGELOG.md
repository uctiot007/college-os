# Changelog

## 2.0.1 (2026-12-03)

Patch update for 2.0.

- **Smoother constellation.** The desktop app now draws at a steady 60 fps, up from about 20.
  - The constellation panel no longer sits on a frosted-glass blur that was redone every frame.
  - Glass blur on the other cards is now opt-in (Settings → Appearance → Glass Blur).
  - The music meter no longer re-renders the whole app on every frame.
- **The section cards open on a click again.** The looping copies of the cards ignored clicks, and most of the time a copy is what's on screen. Grab-to-move is removed; scrolling with a touchpad or mouse wheel still loops endlessly.

## 2.0.0

- First desktop release for macOS, Windows and Linux.
- Instant launch, plus local-first Google Classroom and Gmail with your own OAuth client.
- Separate YouTube Music sign-in, the constellation overview and a focus session.
- Shield blocking and the security hardening.
