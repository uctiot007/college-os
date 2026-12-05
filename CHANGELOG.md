# Changelog

## 1.0.0 (2026-12-05)

First release of the new college-os: a fresh start for the version numbers (the 2.x builds below
were previews).

- **Tauri desktop app.** A small Rust shell replaces Electron on macOS, Windows and Linux.
- **Terminal look.** Monochrome dot-matrix with data-terminal panels; Overview, calendar week view
  (days across, hours down) and a TODAY ticker.
- **Music that plays everything.** Songs stream directly through yt-dlp (the way Noir does); if a
  stream can't be opened, the whole song is downloaded in any format and played from a local
  cache. YouTube's player is only a backup. Skipping silences the old song at once, and songs
  start resolving when you hover them, with the next two prefetched.
- Needs Node.js 22+ (or Deno) on the computer for YouTube's audio.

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
