/* ============================================================================
 * config.js  —  THE ONLY FILE YOU NEED TO EDIT
 * ----------------------------------------------------------------------------
 * 1. Create a (free) Spotify app at  https://developer.spotify.com/dashboard
 * 2. Copy its "Client ID" into CLIENT_ID below.
 * 3. In the Spotify app settings, add a Redirect URI that EXACTLY matches the
 *    URL this page is served from. Examples that Spotify accepts:
 *        http://127.0.0.1:8000/            (local loopback — allowed over http)
 *        https://your-name.github.io/adt-spotify/   (static HTTPS host)
 *    Put that same string in REDIRECT_URI below.
 * 4. That's it. No client secret is ever used or stored (PKCE flow).
 *
 * NOTE ON REDIRECT URIs: Spotify only permits plain http:// for the loopback
 * addresses 127.0.0.1 and [::1]. "localhost" is NOT accepted anymore. Any other
 * host must be https://. See README.md ("Deploying to the panel").
 * ========================================================================== */

window.CONFIG = {
  // ---- REQUIRED ----------------------------------------------------------
  CLIENT_ID: "PASTE_YOUR_SPOTIFY_CLIENT_ID_HERE",

  // If left null, the app auto-detects the current origin+path. That is
  // usually correct. Only hard-code this if auto-detection picks the wrong
  // value (e.g. behind a proxy). It MUST byte-for-byte match a Redirect URI
  // registered in your Spotify app dashboard.
  REDIRECT_URI: null,

  // ---- OPTIONAL / TUNING -------------------------------------------------

  // OAuth scopes. These cover everything the controller does. Don't remove any
  // unless you also remove the feature that needs it.
  SCOPES: [
    "user-read-playback-state",     // now-playing, devices, volume, queue
    "user-modify-playback-state",   // play/pause/next/seek/volume/transfer
    "user-read-currently-playing",  // current track
  ],

  // How often (ms) to re-poll Spotify for authoritative playback state.
  // Progress is interpolated locally between polls, so this can be relaxed.
  POLL_INTERVAL_MS: 1000,

  // Slow down polling to this when the tab/panel is idle (visualizer showing).
  IDLE_POLL_INTERVAL_MS: 4000,

  // Seconds of no touch/mouse before the idle screen / visualizer takes over.
  IDLE_TIMEOUT_S: 45,

  // Target screen. The CSS is fluid, but this hints the layout. The ADT
  // Command 7" panel is typically 1024x600. 800x480 also handled.
  SCREEN: { w: 1024, h: 600 },

  // Try to fetch tempo/energy (audio-features) to drive the beat visualizer.
  // Spotify has been restricting this endpoint for newer apps; if it 403s the
  // app silently falls back to a time-based visualizer. Set false to skip.
  USE_AUDIO_FEATURES: true,

  // LOW-POWER MODE — turn ON for weak targets like the panel's i.MX6 Solo
  // (single Cortex-A9, Vivante GPU, 512 MB RAM). It drops GPU-expensive effects
  // (backdrop blur, big shadows), thins the visualizer, and caps its frame rate
  // to ~30 fps so the UI stays smooth on limited silicon. Leave OFF on a Pi4+.
  LOW_POWER: false,

  // Show a fake demo state when not logged in / no Spotify device is active,
  // so you can style the UI without a live account. Set false for production.
  DEMO_WHEN_IDLE: true,
};
