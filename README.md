# college-os

A personal, local-first student command centre: Google Classroom deadlines, college mail, a calendar,
reminders, hobby streaks and a music deck in one NothingOS-inspired desktop app.

Everything runs on your own computer. There is no college-os server and no shared database: each
student signs in with their **own** Google Cloud app, and their data only travels between their machine
and Google.

## What's inside

| Part | Stack | Notes |
| --- | --- | --- |
| `frontend/` | Next.js 16 (static export), React 19, Tailwind 4 | Constellation overview, settings, themes, music deck |
| `backend/` | FastAPI, SQLAlchemy, SQLite | Local API on 127.0.0.1 with a per-launch session token |
| `desktop-tauri/` | Tauri 2 (Rust), PyInstaller sidecar | Small native window, OS-keychain key storage, locked-down navigation |
| `e2e/` | Playwright | Browser end-to-end tests |

## First run (every student)

1. Open the app. The **Your accounts** screen appears.
2. Create a Google Cloud project and enable the Classroom API and Gmail API.
3. On the OAuth consent screen choose **External**, add your own email, then **Publish app**.
   In Testing mode Google expires sign-ins after 7 days. Google shows an "unverified app" warning when
   you sign in; that is normal for a personal app.
4. Create an OAuth client of type **Desktop app**, download the JSON and paste or upload it in the app.
5. Click **Sign in with Google** for Classroom/Gmail.
6. Optional: **Sign in to YouTube Music**. This is a separate sign-in on music.youtube.com, so it can be a
   different Google account (for example a personal one while Classroom uses your college account).
   Google only allows sign-in in a real browser, so you sign in at music.youtube.com in your own
   browser and paste that tab's Cookie header into the app (the dialog shows how). The session is
   stored encrypted and only sent to music.youtube.com.

Because every student uses their own client, the 100-user cap and Google's verification review for
a shared app never apply.

## Full Google Classroom

Coursework has two tabs. **Deadlines** is the synced view from the Classroom API (calendar, graph,
reminders). **Full Classroom** opens the real classroom.google.com in your own browser: the desktop
app uses Chrome, Edge or Brave as an app-style window when one is installed, otherwise your default
browser. Google blocks sign-in inside embedded app windows, so Classroom is not drawn inside the
page. "Open in Classroom" on an assignment opens that assignment directly.

## Security model

- The backend only listens on `127.0.0.1` and rejects any request without the `X-College-OS-Token`
  header. The desktop app generates a fresh token per launch and hands it to the window through its
  bridge script; it is never written to disk.
- Host allowlist (blocks DNS rebinding), Origin check (blocks other websites), strict CSP and
  `frame-ancestors 'none'` on the app page, `no-store` on API responses, API docs disabled.
- OAuth tokens and the OAuth client are encrypted at rest (Fernet). In the desktop app the key is
  kept in the macOS Keychain / Windows Credential Manager / Secret Service; otherwise a `0600` key file is used.
  Old plaintext `token.json` files are migrated automatically.
- Desktop app (Tauri): the page only gets the app's own commands, and only from
  `http://127.0.0.1:<port>`; navigation and popups are locked to the app (external `https` links
  open in your browser); single instance.
- Requests over 1 MB (or chunked uploads) are refused, the Next.js dev-server origin is not trusted
  in the desktop app, YouTube ids are validated, pasted cookies are reduced to well-formed values and
  never echoed back in errors, and the backend exits by itself if the app is killed.
- The last Classroom and Gmail results are cached encrypted on disk so the app opens instantly
  signed in; the cache and the saved address are deleted on sign-out.

## YouTube terms

- Songs play as audio streams fetched with yt-dlp (the way [Noir](#credits) does), with YouTube's IFrame player
  as the backup and for video mode. This is against YouTube's terms and can break whenever YouTube
  changes things; keep yt-dlp up to date (`pip install -U yt-dlp`). It needs Node.js 22+ or Deno.
- Search, home, radio, Liked Music and your library playlists use YouTube Music's internal web API
  with your own signed-in session. That is against YouTube's terms and can break whenever YouTube
  changes it.

## Personalisation

Open **Settings** with `Cmd/Ctrl + ,` (or `Cmd/Ctrl + K` → "Preferences: Open Settings").

- 7 colour themes (Nothing Ember, Nothing Red, Nothing White, Glyph Mono, Midnight Lab, Forest Notes,
  Sakura Dusk), live-previewed from the command palette ("Preferences: Color Theme"), plus an accent override.
- Heading font, background, corner style, glass blur, density and motion level.
- Overview layout (Constellation graph with a cursor lens and an endless card rail, or Classic cards), which nodes the graph shows, label mode,
  deadline ticker, your name, 12/24-hour clock.
- Lyrics preview under the disc (1–3 upcoming lines), visualizer.
- College mail filter (Gmail query + your college's email domain).
- **Focus session** (timer icon, top right): stopwatch with laps, a customisable pomodoro (focus,
  short and long break lengths, rounds, auto-start) and a silent meditation timer with a breathing
  guide. No music or sounds; the end of a phase shows in the panel and blinks the tab title.
- Edit everything as JSON (like VS Code's `settings.json`), export and import.

Settings are stored locally only.

## Development

```bash
# backend
cd backend && python3 -m venv venv && ./venv/bin/pip install -r requirements.txt -r requirements-dev.txt
./venv/bin/python -m pytest -q tests
COLLEGE_OS_PORT=8000 ./venv/bin/python desktop_entry.py   # writes backend/.api_token on first run

# frontend (dev server on :3000 talks to the backend on :8000)
cd frontend && npm ci
NEXT_PUBLIC_COLLEGE_OS_TOKEN=$(cat ../backend/.api_token) npm run dev

# desktop app (Tauri; uses backend/venv and frontend/out); needs Rust (https://rustup.rs)
cd desktop-tauri && npm ci && npm start
```

Set `COLLEGE_OS_DEMO_DATA=1` to start a fresh data folder with sample events, hobbies and playlists.

### Tests

```bash
cd e2e && npm install && npx playwright install chromium
npx playwright test                                         # browser end-to-end
cd ../desktop-tauri/src-tauri && cargo test                 # desktop shell
```

### Building installers

`cd desktop-tauri && npm run build` (`npm run build:mac` for just the .app and .dmg). Each build targets the CPU of the
machine it runs on, because the Python backend is compiled natively. CI builds macOS (Apple silicon
and Intel), Windows (.msi and setup .exe) and Linux (AppImage and .deb) on tags `v*`. Installers do not bundle
any Google client; each user adds their own in the app.

## Credits

- **[Noir](https://github.com/jfreddin/noir)** by jfreddin (MIT License, © 2026 Sung contributors).
  College OS's music playback follows Noir's approach: resolve each song's audio with
  [yt-dlp](https://github.com/yt-dlp/yt-dlp) and a JavaScript runtime instead of YouTube's embedded
  player, ask for the YouTube Music address of the song, retry with the other audio container when a
  stream fails, use the signed-in YouTube Music session when there is one, and download the whole
  song as a backup when it can't be streamed. The format-selection logic in
  `backend/services/ytstream.py` is adapted from Noir's `helper/catalog.py`.
- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** (Unlicense) fetches the audio streams.
