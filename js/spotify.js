/* ============================================================================
 * spotify.js — Auth state machine + thin Web API client.
 *
 * Responsibilities:
 *   - PKCE login redirect + callback exchange
 *   - Access/refresh token storage in localStorage + transparent refresh
 *   - A `call()` helper that retries once on 401 (refresh) and honours 429
 *   - Typed convenience methods for every endpoint the UI uses
 *
 * The panel is a *controller*: all playback endpoints target whatever Spotify
 * Connect device is currently active (or one you pick), never this browser.
 * ========================================================================== */

const Spotify = (() => {
  const AUTH_URL = "https://accounts.spotify.com/authorize";
  const TOKEN_URL = "https://accounts.spotify.com/api/token";
  const API = "https://api.spotify.com/v1";

  const LS = {
    access: "adt_sp_access_token",
    refresh: "adt_sp_refresh_token",
    expires: "adt_sp_expires_at",
    verifier: "adt_sp_pkce_verifier",
    state: "adt_sp_oauth_state",
  };

  const cfg = window.CONFIG;

  function redirectUri() {
    if (cfg.REDIRECT_URI) return cfg.REDIRECT_URI;
    // Auto: strip query/hash, keep trailing path. Spotify matches exactly.
    const u = new URL(window.location.href);
    u.search = "";
    u.hash = "";
    return u.toString();
  }

  // ---- token accessors ----------------------------------------------------
  const getAccess = () => localStorage.getItem(LS.access);
  const getRefresh = () => localStorage.getItem(LS.refresh);
  const expiresAt = () => Number(localStorage.getItem(LS.expires) || 0);
  const isLoggedIn = () => !!getRefresh() || !!getAccess();

  function storeTokens(data) {
    if (data.access_token) localStorage.setItem(LS.access, data.access_token);
    if (data.refresh_token)
      localStorage.setItem(LS.refresh, data.refresh_token);
    if (data.expires_in)
      localStorage.setItem(
        LS.expires,
        String(Date.now() + (data.expires_in - 60) * 1000) // refresh 60s early
      );
  }

  function logout() {
    Object.values(LS).forEach((k) => localStorage.removeItem(k));
  }

  // ---- login flow ---------------------------------------------------------
  async function beginLogin() {
    if (!cfg.CLIENT_ID || cfg.CLIENT_ID.startsWith("PASTE_")) {
      throw new Error(
        "CLIENT_ID is not set. Edit js/config.js — see README.md step 1."
      );
    }
    const verifier = PKCE.randomString(96);
    const challenge = await PKCE.challengeFromVerifier(verifier);
    const state = PKCE.randomString(24);
    localStorage.setItem(LS.verifier, verifier);
    localStorage.setItem(LS.state, state);

    const p = new URLSearchParams({
      client_id: cfg.CLIENT_ID,
      response_type: "code",
      redirect_uri: redirectUri(),
      code_challenge_method: "S256",
      code_challenge: challenge,
      state,
      scope: cfg.SCOPES.join(" "),
    });
    window.location.href = `${AUTH_URL}?${p.toString()}`;
  }

  // Returns true if a callback was handled (caller should re-render).
  async function handleRedirectCallback() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const err = params.get("error");
    const state = params.get("state");
    if (!code && !err) return false;

    // Clean the URL immediately so a refresh doesn't re-trigger.
    const clean = redirectUri();
    window.history.replaceState({}, document.title, clean);

    if (err) throw new Error("Spotify authorization denied: " + err);
    if (state !== localStorage.getItem(LS.state))
      throw new Error("OAuth state mismatch — possible CSRF, aborting.");

    const verifier = localStorage.getItem(LS.verifier);
    const body = new URLSearchParams({
      client_id: cfg.CLIENT_ID,
      grant_type: "authorization_code",
      code,
      redirect_uri: clean,
      code_verifier: verifier,
    });
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) throw new Error("Token exchange failed: " + (await res.text()));
    storeTokens(await res.json());
    localStorage.removeItem(LS.verifier);
    localStorage.removeItem(LS.state);
    return true;
  }

  let refreshInFlight = null;
  async function refreshAccessToken() {
    const rt = getRefresh();
    if (!rt) throw new Error("No refresh token — must log in again.");
    if (refreshInFlight) return refreshInFlight; // coalesce concurrent refreshes
    refreshInFlight = (async () => {
      const body = new URLSearchParams({
        client_id: cfg.CLIENT_ID,
        grant_type: "refresh_token",
        refresh_token: rt,
      });
      const res = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (!res.ok) {
        // Refresh token revoked/expired — force a fresh login.
        logout();
        throw new Error("Session expired. Please reconnect Spotify.");
      }
      storeTokens(await res.json());
    })();
    try {
      await refreshInFlight;
    } finally {
      refreshInFlight = null;
    }
  }

  async function validAccessToken() {
    if (!getAccess() || Date.now() >= expiresAt()) {
      await refreshAccessToken();
    }
    return getAccess();
  }

  // ---- core request helper ------------------------------------------------
  // path: "/me/player" etc. Returns parsed JSON, or null for 204/empty.
  async function call(path, { method = "GET", query, body, _retry } = {}) {
    const token = await validAccessToken();
    let url = API + path;
    if (query) {
      const q = new URLSearchParams(
        Object.entries(query).filter(([, v]) => v !== undefined && v !== null)
      );
      const s = q.toString();
      if (s) url += "?" + s;
    }
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401 && !_retry) {
      await refreshAccessToken();
      return call(path, { method, query, body, _retry: true });
    }
    if (res.status === 429) {
      const wait = (Number(res.headers.get("Retry-After")) || 1) * 1000;
      await new Promise((r) => setTimeout(r, wait + 100));
      return call(path, { method, query, body, _retry: true });
    }
    if (res.status === 204 || res.status === 202) return null;
    if (!res.ok) {
      const text = await res.text();
      const e = new Error(`Spotify ${res.status}: ${text}`);
      e.status = res.status;
      throw e;
    }
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return null;
    const txt = await res.text();
    return txt ? JSON.parse(txt) : null;
  }

  // ---- typed convenience methods -----------------------------------------
  const api = {
    // read
    player: () => call("/me/player", { query: { additional_types: "track,episode" } }),
    devices: () => call("/me/player/devices"),
    queue: () => call("/me/player/queue"),
    audioFeatures: (id) => call("/audio-features/" + id),

    // transport (optionally target a device_id)
    play: (device_id) =>
      call("/me/player/play", { method: "PUT", query: { device_id } }),
    pause: (device_id) =>
      call("/me/player/pause", { method: "PUT", query: { device_id } }),
    next: (device_id) =>
      call("/me/player/next", { method: "POST", query: { device_id } }),
    previous: (device_id) =>
      call("/me/player/previous", { method: "POST", query: { device_id } }),
    seek: (position_ms, device_id) =>
      call("/me/player/seek", { method: "PUT", query: { position_ms, device_id } }),
    volume: (volume_percent, device_id) =>
      call("/me/player/volume", {
        method: "PUT",
        query: { volume_percent, device_id },
      }),
    shuffle: (state, device_id) =>
      call("/me/player/shuffle", { method: "PUT", query: { state, device_id } }),
    repeat: (state, device_id) =>
      call("/me/player/repeat", { method: "PUT", query: { state, device_id } }),
    transfer: (device_id, play = true) =>
      call("/me/player", { method: "PUT", body: { device_ids: [device_id], play } }),
    addToQueue: (uri, device_id) =>
      call("/me/player/queue", { method: "POST", query: { uri, device_id } }),
  };

  return {
    ...api,
    beginLogin,
    handleRedirectCallback,
    isLoggedIn,
    logout,
    redirectUri,
    validAccessToken,
    _call: call,
  };
})();
