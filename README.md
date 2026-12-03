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
| `desktop/` | Electron 45, PyInstaller sidecar | Sandboxed window, OS-keychain token encryption, Shield ad/tracker blocking |
| `e2e/` | Playwright | Browser and Electron end-to-end tests |

## First run (every student)

1. Open the app. The **Your accounts** screen appears.
2. Create a Google Cloud project and enable the Classroom API, Gmail API and (optional) YouTube Data API v3.
3. On the OAuth consent screen choose **External**, add your own email, then **Publish app**.
   In Testing mode Google expires sign-ins after 7 days. Google shows an "unverified app" warning when
   you sign in; that is normal for a personal app.
4. Create an OAuth client of type **Desktop app**, download the JSON and paste or upload it in the app.
5. Click **Sign in with Google** for Classroom/Gmail, and optionally for YouTube Music.

Because every student uses their own client, the 100-user cap and Google's verification review for
a shared app never apply.

## Security model

- The backend only listens on `127.0.0.1` and rejects any request without the `X-College-OS-Token`
  header. Electron generates a fresh token per launch and hands it to the window through the preload
  bridge; it is never written to disk.
- Host allowlist (blocks DNS rebinding), Origin check (blocks other websites), strict CSP and
  `frame-ancestors 'none'` on the app page, `no-store` on API responses, API docs disabled.
- OAuth tokens and the OAuth client are encrypted at rest (Fernet). In the desktop app the key is
  protected by the OS keychain via Electron `safeStorage`; otherwise a `0600` key file is used.
  Old plaintext `token.json` files are migrated automatically.
- Electron: `sandbox`, `contextIsolation`, no Node in the renderer, navigation and popups locked to
  the app (external `https` links open in your browser), camera/mic/location permissions denied,
  single instance, DevTools off in packaged builds.
- **Shield**: Brave-style network blocking using EasyList/EasyPrivacy-based lists (Ghostery's
  open-source engine), cached for offline use, with a built-in fallback list. Toggle it in
  Settings → Privacy. Note: YouTube's terms don't allow blocking ads in its embedded player.

## YouTube terms

- Playback uses YouTube's official IFrame player, which now stays visible (at least 200×200) as a
  mini player instead of a hidden 1×1 frame.
- Search, home and radio still use YouTube Music's internal web API. That is against YouTube's terms
  and can break whenever YouTube changes it. Your own playlists and likes use the official
  YouTube Data API.

## Personalisation

Open **Settings** with `Cmd/Ctrl + ,` (or `Cmd/Ctrl + K` → "Preferences: Open Settings").

- 7 colour themes (Nothing Ember, Nothing Red, Nothing White, Glyph Mono, Midnight Lab, Forest Notes,
  Sakura Dusk), live-previewed from the command palette ("Preferences: Color Theme"), plus an accent override.
- Heading font, background, corner style, glass blur, density and motion level.
- Overview layout (Constellation graph or Classic cards), which nodes the graph shows, label mode,
  deadline ticker, your name, 12/24-hour clock.
- Lyrics preview under the disc (1–3 upcoming lines), visualizer.
- College mail filter (Gmail query + your college's email domain).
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

# desktop app (uses backend/venv and frontend/out)
cd frontend && DESKTOP_EXPORT=1 npm run build
cd ../desktop && npm ci && npm start
```

Set `COLLEGE_OS_DEMO_DATA=1` to start a fresh data folder with sample events, hobbies and playlists.

### Tests

```bash
cd e2e && npm install && npx playwright install chromium
npx playwright test                                         # browser end-to-end
xvfb-run -a npx playwright test -c playwright.electron.config.ts   # Electron (Linux); drop xvfb-run on macOS
```

### Building installers

`cd desktop && npm run build:mac` (or `build:win`). CI builds both on tags `v*`. Installers do not bundle
any Google client; each user adds their own in the app.
