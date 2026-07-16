# ADT × Spotify — touchscreen controller

A fullscreen, touch-first **Spotify Connect controller** designed for a
repurposed **ADT Command 7" panel** (model `ADT7AIO`, the ADT-branded Resideo
ProSeries AIO7). It does **not** play audio itself — it remote-controls
playback on any Spotify Connect device (phone, speaker, computer, receiver) over
Wi-Fi, exactly matching how you described the project.

It is a **dependency-free static web app** (HTML/CSS/vanilla JS). That is a
deliberate choice: until the panel's SoC/OS is positively identified (see
[`HARDWARE_IDENTIFICATION.md`](HARDWARE_IDENTIFICATION.md)), a web app is the one
target that runs everywhere the project might land — the panel's own browser/
WebView if one is exposed, an Android board, or (the most likely end state) a
small SBC like a Raspberry Pi driving the original display in kiosk mode.

---

## Features

- Large album art with **live color theming** extracted from the artwork
- Track / artist / album, seekable **progress bar**
- **Play / pause / previous / next**, shuffle, repeat (off/context/track)
- **Volume** slider (controls the active Connect device)
- **Queue** viewer
- **Spotify Connect device picker** — transfer playback between devices
- **Idle screen** with a beat-reactive visualizer + clock
- **Demo mode** to skin/preview the UI with no account
- Auto token refresh; survives reboots (tokens in `localStorage`)

---

## 1. Register a Spotify app (2 minutes, free)

1. Go to <https://developer.spotify.com/dashboard> → **Create app**.
2. Name it anything. For **Redirect URI**, add the exact URL you will serve the
   app from (see §3 for the choices). You can add several.
3. Copy the **Client ID**.
4. Open [`js/config.js`](js/config.js) and paste it into `CLIENT_ID`.

No client secret is ever used — this app uses the **Authorization Code + PKCE**
flow, which is the correct, secret-less flow for a device/browser.

> ⚠️ **Premium required for control.** Spotify's remote-control endpoints
> (play/pause/next/seek/volume/transfer) require a **Spotify Premium** account.
> A Free account can authenticate and *read* now-playing state but Spotify will
> reject the control calls with `403`. This is a Spotify platform rule, not a
> limitation of this app.

---

## 2. Redirect URI rules (read this — it's the #1 gotcha)

Spotify only accepts:

- **`https://…`** for any normal host, **or**
- **`http://127.0.0.1:PORT/…`** or `http://[::1]:PORT/…` for local loopback.

`http://localhost` is **no longer accepted** by Spotify. Use the literal IP
`127.0.0.1`. The Redirect URI in your dashboard must match the served URL
**byte for byte** (including the trailing slash). The app auto-detects its own
origin; if that ever picks the wrong value, hard-code `REDIRECT_URI` in
`js/config.js`.

---

## 3. Where to host it

Pick whichever matches how far along the hardware repurpose is.

### A. Static HTTPS host (simplest, recommended)
Push this folder to **GitHub Pages**, **Netlify**, **Cloudflare Pages**, etc.
You get an `https://…` URL. Add that exact URL as the Redirect URI. The panel
just needs a browser pointed at it. Nothing else to run.

### B. Local loopback on the device
If the app runs on the same machine that opens it (e.g. a Pi kiosk), serve it on
loopback and use the `127.0.0.1` redirect exception:

```bash
cd adt-spotify-controller
python3 -m http.server 8000 --bind 127.0.0.1
# open http://127.0.0.1:8000/  and register that as the Redirect URI
```

### C. LAN host over HTTPS
If another box on the LAN serves it to the panel, it must be **HTTPS** (self-
signed is fine, but the panel's browser must trust the cert). Loopback-only
`http` will not work across the network.

---

## 4. Run it as a kiosk

**Raspberry Pi (Chromium kiosk)** — the most common repurpose target once the
original board proves locked (it almost certainly is; see the hardware doc):

```bash
chromium-browser --kiosk --incognito --noerrdialogs \
  --disable-pinch --overscroll-history-navigation=0 \
  --check-for-update-interval=31536000 \
  http://127.0.0.1:8000/
```

Rotate/scale to the panel's native resolution (the ADT 7" is typically
**1024×600**; the CSS also handles 800×480).

**Android board / WebView** — if the panel (or a drop-in board) turns out to run
Android, wrap this folder in a WebView activity or a Trusted Web Activity. Set
`webSettings.javaScriptEnabled = true` and `domStorageEnabled = true`
(localStorage is required for the tokens). Point it at your hosted URL from §3A.

---

## 5. First launch

1. Open the app → **Connect Spotify** → approve the scopes → you're returned to
   the controller automatically.
2. If nothing is playing, tap the **device chip** (top-left) and pick a Connect
   device, or start playback once in the Spotify app; the panel takes over from
   there.
3. Tap **Preview interface (demo)** any time to style/preview without an account.

---

## 6. Configuration knobs (`js/config.js`)

| Key | Meaning |
|-----|---------|
| `CLIENT_ID` | Your Spotify app client id (**required**) |
| `REDIRECT_URI` | Usually leave `null` (auto). Override only if auto-detect is wrong |
| `POLL_INTERVAL_MS` | How often authoritative state is fetched (progress is interpolated locally between polls) |
| `IDLE_TIMEOUT_S` | Seconds of no touch before the visualizer takes over |
| `USE_AUDIO_FEATURES` | Try to fetch tempo/energy to drive the beat visualizer (silently falls back if Spotify restricts the endpoint) |
| `DEMO_WHEN_IDLE` | Show the "Preview interface" button on the login screen |
| `LOW_POWER` | **Turn ON for the panel's i.MX6** (or any weak GPU): drops blur/shadows, thins the visualizer, caps it to ~30 fps. Leave OFF on a Pi 4+. |

---

## 7. Files

```
adt-spotify-controller/
├── index.html               # layout / DOM
├── css/styles.css           # dark, touch-first, 1024×600 (and 800×480)
├── js/
│   ├── config.js            # ⟵ the only file you edit
│   ├── pkce.js              # PKCE helpers (native crypto)
│   ├── util.js              # time fmt + album-art color extraction
│   ├── spotify.js           # OAuth + token refresh + Web API client
│   ├── visualizer.js        # idle canvas beat visualizer
│   └── app.js               # controller: polling, render, input, panels
├── kiosk/                   # deploy fullscreen + autostart (Pi or the panel)
│   ├── start-kiosk.sh
│   ├── spotify-kiosk.service
│   └── KIOSK_README.md
├── README.md
├── HARDWARE_IDENTIFICATION.md   # identify/reverse the panel safely
└── FLASHING_IMX6.md             # this panel's i.MX6 test + flash procedure
```

## Deploying to the panel / a Pi

See [`kiosk/KIOSK_README.md`](kiosk/KIOSK_README.md) for the fullscreen
auto-start kit, and [`FLASHING_IMX6.md`](FLASHING_IMX6.md) for getting control
of the panel's own i.MX6. Set `LOW_POWER: true` before running on the i.MX6.

## 8. Privacy / security notes

- Tokens live only in the panel's `localStorage`; nothing is sent anywhere
  except Spotify's own API. There is no backend and no client secret.
- Album art is loaded directly from Spotify's CDN (needed for color extraction).
- To fully sign out, open **Settings ▸ Disconnect Spotify**.

---

## Known limitations

- **Premium** is required for playback control (Spotify rule — see §1).
- The **beat visualizer** is an *estimate*: the panel isn't the audio source, so
  motion is driven by the track's tempo/energy (when Spotify exposes them) phase-
  locked to the live playback position, not by real audio analysis.
- `audio-features` is being restricted by Spotify for newly created apps; if it
  returns `403` the visualizer silently falls back to a time-based animation.

## License

MIT — see [LICENSE](LICENSE).
