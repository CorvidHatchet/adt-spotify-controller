# Kiosk deployment kit

Turns any Linux target into a fullscreen, auto-starting Spotify controller.
Same steps whether it runs on the **repurposed panel's own i.MX6** (if we get
control of it) or a **Raspberry Pi** driving the panel's screen.

## Why loopback
The app is served at **`http://127.0.0.1:8000/`**. That address is a "secure
context", which Spotify's PKCE login and `crypto.subtle` both require — so the
kiosk always serves + views on loopback. Register `http://127.0.0.1:8000/` as a
Redirect URI in your Spotify app dashboard (see main README §2).

## Quick start (any X11 Linux / Raspberry Pi OS)
```bash
sudo mkdir -p /opt/adt-spotify
sudo cp -r <this repo>/* /opt/adt-spotify/
chmod +x /opt/adt-spotify/kiosk/start-kiosk.sh

# test it once in a running desktop session:
/opt/adt-spotify/kiosk/start-kiosk.sh
```

## Autostart — simplest (Pi, autologin to console)
Add to `~/.bash_profile` (or `~/.xinitrc` if you `startx`):
```bash
# ~/.xinitrc
exec /opt/adt-spotify/kiosk/start-kiosk.sh
```
Enable console autologin (`sudo raspi-config` → System → Boot/Auto Login →
Console Autologin), and add `startx` at the end of `~/.bash_profile`.

## Autostart — systemd
```bash
sudo cp /opt/adt-spotify/kiosk/spotify-kiosk.service /etc/systemd/system/
sudo systemctl enable --now spotify-kiosk
```
(Adjust `User=` and `DISPLAY=` in the unit for your setup.)

## Screen: 1024×600, no blanking, no cursor
- The panel is **1024×600**. Set that in `/boot/firmware/config.txt`
  (`hdmi_cvt`/`framebuffer_width/height`) or your display driver, or add
  `--window-size=1024,600` to the Chromium flags in `start-kiosk.sh`.
- `start-kiosk.sh` already disables DPMS/blanking (`xset`) and hides the cursor
  (`unclutter`). Install them if missing: `sudo apt install unclutter x11-xserver-utils`.
- Rotation (if the panel is mounted rotated): `xrandr --output <name> --rotate left`,
  or `display_rotate` / `video=` kernel arg.

## Weak-GPU targets (the i.MX6 Solo)
1. Set **`LOW_POWER: true`** in `js/config.js` — drops blur/shadows, thins the
   visualizer, caps it to ~30 fps.
2. Prefer **`cog`/WPE WebKit** over Chromium if available — far lighter on RAM
   and the Vivante GPU. `start-kiosk.sh` auto-uses `cog` if Chromium is absent.
3. If Chromium is the only option, add `--disable-gpu-compositing` or
   `--use-gl=egl` to taste depending on the driver.

## Sanity check
After launch you should see the login card. Tap **Connect Spotify** once; you'll
be redirected back and land on the player. If the redirect fails, the Redirect
URI in the Spotify dashboard doesn't byte-match `http://127.0.0.1:8000/`.
