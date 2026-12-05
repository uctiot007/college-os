# college-os desktop (Tauri)

The college-os desktop app: a Rust + Tauri shell around the Next.js export (`frontend/out`) and the
Python backend. It replaced the earlier Electron shell in v1.0.

## Run it (macOS)

```bash
xcode-select --install            # once, if you don't have the command line tools
curl https://sh.rustup.rs -sSf | sh -s -- -y && source "$HOME/.cargo/env"   # once
cd desktop-tauri
npm install
npm start                          # builds the frontend export, then `tauri dev`
```

`npm start` uses `backend/venv` (or a sidecar already built in `desktop-tauri/sidecar` by `npm run build:sidecar`).
`npm run build:mac` makes `src-tauri/target/release/bundle/macos/college-os.app` and a .dmg, with the
PyInstaller backend inside.

## What maps to what

| Electron (`desktop/main.js`)                | Tauri (`src-tauri/src`)                                   |
| ------------------------------------------- | --------------------------------------------------------- |
| splash `data:` URL, then `loadURL(backend)` | `splash/index.html`, then `navigate()` after `/health`    |
| `spawn` sidecar / venv, stdin kept open     | `backend.rs`, same env vars and exit-with-parent pipe     |
| `preload.js` + `ipcMain.handle`             | `bridge.js` (init script) + `#[tauri::command]`s          |
| `isTrustedSender`                           | runtime capability for `http://127.0.0.1:<port>/*` only, plus a URL check in each command |
| `safeStorage` key file                      | the key itself in macOS Keychain / Windows Credential Manager (`keyring`) |
| `-webkit-app-region: drag`                  | `data-tauri-drag-region` on the same empty strip          |
| `will-navigate` / `setWindowOpenHandler`    | `on_navigation` / `on_new_window` + a link-click hook in `bridge.js` |
| `requestSingleInstanceLock`                 | `tauri-plugin-single-instance`                            |
| Shield (Ghostery adblocker on the session)  | **not ported**: WebKit has no request-blocking hook in Tauri |

App data lives in `~/Library/Application Support/com.collegeos.tauri`, separate from the Electron
app's, so the two never fight over one database. Sign in once more in the Tauri app.
