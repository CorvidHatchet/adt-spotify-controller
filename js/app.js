/* ============================================================================
 * app.js — controller: state polling, rendering, input, idle, panels.
 * ========================================================================== */

(() => {
  const cfg = window.CONFIG;
  const $ = (id) => document.getElementById(id);

  // ---- app state ---------------------------------------------------------
  const state = {
    view: "login",           // login | player | idle
    playback: null,          // last /me/player payload
    localPos: 0,             // interpolated position (ms)
    localPosBase: 0,         // playback.progress_ms at last sync
    syncedAt: 0,             // performance.now() at last sync
    isPlaying: false,
    duration: 0,
    deviceId: null,
    deviceName: "No device",
    volume: null,            // 0..100 or null
    shuffle: false,
    repeat: "off",           // off | context | track
    trackId: null,
    accent: [88, 130, 200],
    lastInteraction: Date.now(),
    scrubbing: false,
    volScrubbing: false,
    optimisticUntil: 0,      // ignore server 'is_playing' briefly after a toggle
    demo: false,
  };

  let pollTimer = null;

  // =========================================================================
  // BOOT
  // =========================================================================
  async function boot() {
    wireEvents();
    if (cfg.LOW_POWER) document.body.classList.add("low-power");
    Visualizer.configure(!!cfg.LOW_POWER);
    tickClock();
    setInterval(tickClock, 1000 * 10);

    try {
      const handled = await Spotify.handleRedirectCallback();
      if (handled) {
        /* fresh login, fall through to player */
      }
    } catch (e) {
      showLogin(e.message);
      return;
    }

    if (!Spotify.isLoggedIn()) {
      // Always show the login screen so "Connect Spotify" is reachable.
      // A demo preview is available from the login card (see wireEvents).
      showLogin();
      return;
    }

    showPlayer();
    startPolling();
    requestAnimationFrame(interpolate);
    Visualizer.attach($("viz-canvas"));
  }

  // =========================================================================
  // VIEWS
  // =========================================================================
  function setView(v) {
    state.view = v;
    $("view-login").classList.toggle("hidden", v !== "login");
    $("view-player").classList.toggle("hidden", v !== "player");
    $("view-idle").classList.toggle("hidden", v !== "idle");
  }

  function showLogin(err) {
    setView("login");
    const el = $("login-error");
    if (err) {
      el.textContent = err;
      el.classList.remove("hidden");
    } else el.classList.add("hidden");
  }

  function showPlayer() {
    setView("player");
    fillSettings();
  }

  function enterIdle() {
    if (state.view !== "player") return;
    setView("idle");
    Visualizer.attach($("viz-canvas"));
    Visualizer.setTrack({ accent: state.accent });
    Visualizer.start(() => (state.isPlaying ? currentPos() : null));
    renderIdle();
  }

  function exitIdle() {
    if (state.view !== "idle") return;
    Visualizer.stop();
    setView("player");
  }

  // =========================================================================
  // POLLING + INTERPOLATION
  // =========================================================================
  function startPolling() {
    stopDemo();
    if (pollTimer) clearTimeout(pollTimer);
    const loop = async () => {
      try {
        await refresh();
      } catch (e) {
        if (/reconnect|expired/i.test(e.message)) {
          showLogin(e.message);
          return;
        }
        console.warn("poll error", e);
      }
      const idle = state.view === "idle";
      pollTimer = setTimeout(
        loop,
        idle ? cfg.IDLE_POLL_INTERVAL_MS : cfg.POLL_INTERVAL_MS
      );
    };
    loop();
  }

  async function refresh() {
    const pb = await Spotify.player();
    applyPlayback(pb);
  }

  function applyPlayback(pb) {
    state.playback = pb;

    if (!pb || !pb.item) {
      // Nothing active. Keep device name if present.
      state.isPlaying = false;
      if (pb && pb.device) {
        state.deviceId = pb.device.id;
        state.deviceName = pb.device.name;
        state.volume = pb.device.volume_percent;
      } else {
        state.deviceName = "No device";
      }
      renderEmpty();
      renderDeviceChip();
      return;
    }

    const item = pb.item;
    state.duration = item.duration_ms || 0;
    state.localPosBase = pb.progress_ms || 0;
    state.syncedAt = performance.now();

    // Respect a brief optimistic window after a manual play/pause tap.
    if (Date.now() > state.optimisticUntil) {
      state.isPlaying = !!pb.is_playing;
    }

    if (pb.device) {
      state.deviceId = pb.device.id;
      state.deviceName = pb.device.name;
      if (!state.volScrubbing) state.volume = pb.device.volume_percent;
    }
    state.shuffle = !!pb.shuffle_state;
    state.repeat = pb.repeat_state || "off";

    const newTrack = item.id !== state.trackId;
    state.trackId = item.id;

    renderTrack(item, pb);
    renderTransport();
    renderDeviceChip();
    renderVolume();

    if (newTrack) onNewTrack(item);
  }

  async function onNewTrack(item) {
    const art = bestImage(item);
    const pal = await Util.paletteFromImage(art);
    state.accent = pal.accent;
    applyAccent(pal.accent, pal.dark);
    Visualizer.setTrack({ accent: pal.accent });

    // Optional: tempo/energy for the visualizer beat grid.
    if (cfg.USE_AUDIO_FEATURES && item.type === "track" && item.id) {
      try {
        const f = await Spotify.audioFeatures(item.id);
        if (f) Visualizer.setTrack({ tempo: f.tempo, energy: f.energy, accent: pal.accent });
      } catch (_) { /* endpoint restricted — ignore, fallback visualizer */ }
    }
  }

  function currentPos() {
    if (!state.isPlaying) return state.localPosBase;
    const elapsed = performance.now() - state.syncedAt;
    return Math.min(state.localPosBase + elapsed, state.duration);
  }

  function interpolate() {
    if (state.view === "player" && !state.scrubbing) {
      const pos = currentPos();
      state.localPos = pos;
      const pct = state.duration ? (pos / state.duration) * 100 : 0;
      $("progress-fill").style.width = pct + "%";
      $("progress-knob").style.left = pct + "%";
      $("pos-time").textContent = Util.fmtTime(pos);
    }
    // idle transition
    if (
      state.view === "player" &&
      Date.now() - state.lastInteraction > cfg.IDLE_TIMEOUT_S * 1000
    ) {
      enterIdle();
    }
    requestAnimationFrame(interpolate);
  }

  // =========================================================================
  // RENDER
  // =========================================================================
  function bestImage(item) {
    const imgs =
      (item.album && item.album.images) || (item.images) || [];
    if (!imgs.length) return null;
    return imgs[0].url; // Spotify returns largest first
  }

  function renderTrack(item, pb) {
    $("track-name").textContent = item.name || "—";
    const artists =
      (item.artists && item.artists.map((a) => a.name).join(", ")) ||
      (item.show && item.show.name) || "—";
    $("artist-name").textContent = artists;
    $("album-name").textContent =
      (item.album && item.album.name) || "";
    $("dur-time").textContent = Util.fmtTime(item.duration_ms);

    const art = bestImage(item);
    const img = $("album-art");
    if (art) {
      if (img.src !== art) img.src = art;
      img.classList.remove("hidden");
      $("art-fallback").classList.add("hidden");
    } else {
      img.classList.add("hidden");
      $("art-fallback").classList.remove("hidden");
    }
  }

  function renderEmpty() {
    $("track-name").textContent = state.demo ? "Demo mode" : "Nothing playing";
    $("artist-name").textContent = state.demo
      ? "Connect Spotify to go live"
      : "Pick a device, then press play in Spotify";
    $("album-name").textContent = "";
    $("dur-time").textContent = "0:00";
    $("pos-time").textContent = "0:00";
    $("progress-fill").style.width = "0%";
    $("album-art").classList.add("hidden");
    $("art-fallback").classList.remove("hidden");
    renderTransport();
  }

  function renderTransport() {
    $("ic-play").classList.toggle("hidden", state.isPlaying);
    $("ic-pause").classList.toggle("hidden", !state.isPlaying);
    $("btn-shuffle").classList.toggle("active", state.shuffle);
    const rep = $("btn-repeat");
    rep.classList.toggle("active", state.repeat !== "off");
    $("repeat-badge").classList.toggle("hidden", state.repeat !== "track");
  }

  function renderDeviceChip() {
    $("device-name").textContent = state.deviceName || "No device";
  }

  function renderVolume() {
    const v = state.volume;
    if (v == null) {
      $("vol-label").textContent = "—";
      return;
    }
    $("vol-fill").style.width = v + "%";
    $("vol-knob").style.left = v + "%";
    $("vol-label").textContent = v + "%";
  }

  function renderIdle() {
    $("idle-track-name").textContent =
      (state.playback && state.playback.item && state.playback.item.name) || "";
    $("idle-artist").textContent =
      (state.playback &&
        state.playback.item &&
        state.playback.item.artists &&
        state.playback.item.artists.map((a) => a.name).join(", ")) || "";
    $("idle-clock").textContent = clockString();
  }

  function applyAccent(accent, dark) {
    const r = document.documentElement.style;
    r.setProperty("--accent", accent.join(" "));
    const a2 = dark || accent.map((v) => Math.round(v * 0.5));
    r.setProperty("--accent-2", a2.join(" "));
  }

  // =========================================================================
  // CLOCK
  // =========================================================================
  function clockString() {
    const d = new Date();
    let h = d.getHours();
    const m = d.getMinutes().toString().padStart(2, "0");
    const ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${h}:${m} ${ap}`;
  }
  function tickClock() {
    const s = clockString();
    $("clock").textContent = s;
    if (state.view === "idle") $("idle-clock").textContent = s;
  }

  // =========================================================================
  // ACTIONS  (optimistic UI, then fire API)
  // =========================================================================
  const dev = () => state.deviceId || undefined;

  async function togglePlay() {
    // optimistic
    state.isPlaying = !state.isPlaying;
    state.localPosBase = currentPos();
    state.syncedAt = performance.now();
    state.optimisticUntil = Date.now() + 1500;
    renderTransport();
    if (state.demo) return;
    try {
      if (state.isPlaying) await Spotify.play(dev());
      else await Spotify.pause(dev());
    } catch (e) {
      handleNoDevice(e, "play/pause");
    }
  }

  async function next() {
    if (state.demo) return;
    try {
      await Spotify.next(dev());
      setTimeout(refresh, 350);
    } catch (e) { handleNoDevice(e, "skip"); }
  }
  async function prev() {
    // Common behaviour: restart track if >3s in, else previous.
    if (state.demo) { state.localPosBase = 0; state.syncedAt = performance.now(); return; }
    try {
      if (currentPos() > 3000) {
        await Spotify.seek(0, dev());
        state.localPosBase = 0; state.syncedAt = performance.now();
      } else {
        await Spotify.previous(dev());
        setTimeout(refresh, 350);
      }
    } catch (e) { handleNoDevice(e, "previous"); }
  }

  async function toggleShuffle() {
    state.shuffle = !state.shuffle;
    renderTransport();
    if (state.demo) return;
    try { await Spotify.shuffle(state.shuffle, dev()); }
    catch (e) { handleNoDevice(e, "shuffle"); }
  }
  async function cycleRepeat() {
    const order = ["off", "context", "track"];
    state.repeat = order[(order.indexOf(state.repeat) + 1) % 3];
    renderTransport();
    if (state.demo) return;
    try { await Spotify.repeat(state.repeat, dev()); }
    catch (e) { handleNoDevice(e, "repeat"); }
  }

  async function seekTo(ms) {
    ms = Util.clamp(Math.round(ms), 0, state.duration);
    state.localPosBase = ms; state.syncedAt = performance.now();
    try { await Spotify.seek(ms, dev()); }
    catch (e) { handleNoDevice(e, "seek"); }
  }

  let volCommitTimer = null;
  function setVolume(v, commit) {
    v = Util.clamp(Math.round(v), 0, 100);
    state.volume = v;
    renderVolume();
    if (commit) {
      clearTimeout(volCommitTimer);
      volCommitTimer = setTimeout(async () => {
        try { await Spotify.volume(v, dev()); }
        catch (e) { handleNoDevice(e, "volume"); }
      }, 180);
    }
  }

  function handleNoDevice(e, what) {
    console.warn(what, e);
    if (e && (e.status === 404 || /NO_ACTIVE_DEVICE|No active device/i.test(e.message))) {
      toast("No active Spotify device. Pick one from the device list.");
      openPanel("panel-devices");
      loadDevices();
    } else if (e && e.status === 403) {
      toast("Spotify blocked that (Premium required for remote control).");
    } else if (/reconnect|expired/i.test(e.message || "")) {
      showLogin(e.message);
    } else {
      toast("Couldn't " + what + ".");
    }
  }

  // =========================================================================
  // PANELS: queue / devices / settings
  // =========================================================================
  function openPanel(id) {
    $("panel-scrim").classList.remove("hidden");
    $(id).classList.remove("hidden");
    interact();
  }
  function closePanels() {
    $("panel-scrim").classList.add("hidden");
    ["panel-queue", "panel-devices", "panel-settings"].forEach((p) =>
      $(p).classList.add("hidden")
    );
  }

  async function loadQueue() {
    const list = $("queue-list");
    const now = $("queue-now");
    list.innerHTML = "";
    now.innerHTML = "";
    try {
      const q = await Spotify.queue();
      if (q && q.currently_playing) {
        now.appendChild(queueRow(q.currently_playing, true));
      }
      const items = (q && q.queue) || [];
      $("queue-empty").classList.toggle("hidden", items.length > 0);
      items.slice(0, 40).forEach((it) => list.appendChild(queueRow(it, false)));
    } catch (e) {
      $("queue-empty").classList.remove("hidden");
      $("queue-empty").textContent = "Queue unavailable: " + e.message;
    }
  }

  function queueRow(item, isNow) {
    const li = document.createElement("li");
    li.className = "q-item" + (isNow ? " q-now" : "");
    const art = bestImage(item);
    const artists =
      (item.artists && item.artists.map((a) => a.name).join(", ")) ||
      (item.show && item.show.name) || "";
    li.innerHTML = `
      ${art ? `<img class="q-art" src="${art}" alt="">` : `<div class="q-art"></div>`}
      <div class="q-meta">
        <div class="q-title">${escapeHtml(item.name || "")}</div>
        <div class="q-artist">${escapeHtml(artists)}</div>
      </div>`;
    return li;
  }

  async function loadDevices() {
    const list = $("device-list");
    list.innerHTML = "";
    try {
      const d = await Spotify.devices();
      const items = (d && d.devices) || [];
      $("devices-empty").classList.toggle("hidden", items.length > 0);
      items.forEach((dv) => list.appendChild(deviceRow(dv)));
    } catch (e) {
      $("devices-empty").classList.remove("hidden");
      $("devices-empty").textContent = "Devices unavailable: " + e.message;
    }
  }

  function deviceRow(dv) {
    const li = document.createElement("li");
    li.className = "d-item" + (dv.is_active ? " active" : "");
    const icon = deviceIcon(dv.type);
    li.innerHTML = `
      <div class="d-ic">${icon}</div>
      <div class="q-meta">
        <div class="d-name">${escapeHtml(dv.name)}</div>
        <div class="d-type">${escapeHtml(dv.type)}${dv.volume_percent != null ? " · " + dv.volume_percent + "%" : ""}</div>
      </div>
      ${dv.is_active ? `<span class="d-badge">PLAYING</span>` : ""}`;
    li.addEventListener("click", async () => {
      try {
        await Spotify.transfer(dv.id, state.isPlaying);
        state.deviceId = dv.id;
        state.deviceName = dv.name;
        renderDeviceChip();
        toast("Playing on " + dv.name);
        closePanels();
        setTimeout(refresh, 500);
      } catch (e) { handleNoDevice(e, "switch device"); }
    });
    return li;
  }

  function deviceIcon(type) {
    const t = (type || "").toLowerCase();
    const p =
      t === "computer" ? "M4 5h16v10H4zm-2 12h20v2H2z" :
      t === "smartphone" ? "M7 2h10v20H7zm3 17h4v-1h-4z" :
      t === "speaker" ? "M6 2h12v20H6zm6 6a4 4 0 100 8 4 4 0 000-8z" :
      t === "tv" ? "M3 4h18v12H3zm6 16h6v-2H9z" :
      t === "castvideo" || t === "castaudio" ? "M1 18v3h3a3 3 0 00-3-3zm0-4v2a5 5 0 015 5h2A7 7 0 001 14zm0-4v2a9 9 0 019 9h2A11 11 0 001 10zM21 3H3v2h18v14h-8v2h8a2 2 0 002-2V5a2 2 0 00-2-2z" :
      "M6 2h12v20H6z";
    return `<svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="${p}"/></svg>`;
  }

  function fillSettings() {
    $("set-redirect").textContent = Spotify.redirectUri();
    $("set-poll").textContent = cfg.POLL_INTERVAL_MS + " ms";
    $("set-idle").textContent = cfg.IDLE_TIMEOUT_S + " s";
  }

  // =========================================================================
  // SLIDERS (touch + mouse), shared logic
  // =========================================================================
  function attachSlider(trackEl, { onDrag, onCommit, disabled }) {
    let dragging = false;
    const pct = (clientX) => {
      const r = trackEl.getBoundingClientRect();
      return Util.clamp((clientX - r.left) / r.width, 0, 1);
    };
    const down = (x) => {
      if (disabled && disabled()) return;
      dragging = true;
      trackEl.classList.add("scrubbing");
      onDrag(pct(x), false);
    };
    const move = (x) => { if (dragging) onDrag(pct(x), false); };
    const up = (x) => {
      if (!dragging) return;
      dragging = false;
      trackEl.classList.remove("scrubbing");
      onCommit(pct(x));
    };

    trackEl.addEventListener("touchstart", (e) => { interact(); down(e.touches[0].clientX); e.preventDefault(); }, { passive: false });
    trackEl.addEventListener("touchmove", (e) => { move(e.touches[0].clientX); e.preventDefault(); }, { passive: false });
    trackEl.addEventListener("touchend", (e) => { up((e.changedTouches[0] || {}).clientX); });

    trackEl.addEventListener("mousedown", (e) => { interact(); down(e.clientX); });
    window.addEventListener("mousemove", (e) => move(e.clientX));
    window.addEventListener("mouseup", (e) => up(e.clientX));
  }

  // =========================================================================
  // INPUT WIRING
  // =========================================================================
  function interact() {
    state.lastInteraction = Date.now();
    if (state.view === "idle") exitIdle();
  }

  function wireEvents() {
    // any touch/click/keypress counts as interaction
    ["pointerdown", "keydown", "wheel"].forEach((ev) =>
      document.addEventListener(ev, interact, { passive: true })
    );

    $("btn-login").addEventListener("click", async () => {
      try { await Spotify.beginLogin(); }
      catch (e) { showLogin(e.message); }
    });

    $("btn-demo").addEventListener("click", () => {
      showPlayer();
      startDemo();
    });

    $("btn-play").addEventListener("click", togglePlay);
    $("btn-next").addEventListener("click", next);
    $("btn-prev").addEventListener("click", prev);
    $("btn-shuffle").addEventListener("click", toggleShuffle);
    $("btn-repeat").addEventListener("click", cycleRepeat);

    $("btn-queue").addEventListener("click", () => { openPanel("panel-queue"); loadQueue(); });
    $("btn-devices").addEventListener("click", () => { openPanel("panel-devices"); loadDevices(); });
    $("btn-settings").addEventListener("click", () => { fillSettings(); openPanel("panel-settings"); });
    $("btn-logout").addEventListener("click", () => { Spotify.logout(); location.reload(); });

    $("panel-scrim").addEventListener("click", closePanels);
    document.querySelectorAll(".panel-close").forEach((b) =>
      b.addEventListener("click", closePanels)
    );

    // idle view: tapping anywhere returns to player
    $("view-idle").addEventListener("pointerdown", exitIdle);

    // progress slider
    attachSlider($("progress-track"), {
      disabled: () => !state.duration,
      onDrag: (p) => {
        state.scrubbing = true;
        const ms = p * state.duration;
        $("progress-fill").style.width = p * 100 + "%";
        $("progress-knob").style.left = p * 100 + "%";
        $("pos-time").textContent = Util.fmtTime(ms);
      },
      onCommit: (p) => {
        state.scrubbing = false;
        if (!state.demo) seekTo(p * state.duration);
      },
    });

    // volume slider
    attachSlider($("vol-track"), {
      onDrag: (p) => { state.volScrubbing = true; setVolume(p * 100, false); },
      onCommit: (p) => { state.volScrubbing = false; if (!state.demo) setVolume(p * 100, true); },
    });

    // keyboard niceties for desktop testing
    document.addEventListener("keydown", (e) => {
      if (state.view !== "player") return;
      if (e.code === "Space") { e.preventDefault(); togglePlay(); }
      if (e.code === "ArrowRight") next();
      if (e.code === "ArrowLeft") prev();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && Spotify.isLoggedIn()) refresh().catch(() => {});
    });
  }

  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add("hidden"), 3200);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  // =========================================================================
  // DEMO MODE (no login) — lets you skin/see the UI without an account.
  // =========================================================================
  let demoTimer = null;
  function startDemo() {
    state.demo = true;
    const demo = {
      is_playing: true,
      shuffle_state: false,
      repeat_state: "off",
      device: { id: "demo", name: "Demo (living room)", volume_percent: 55 },
      progress_ms: 42000,
      item: {
        id: "demo-track",
        type: "track",
        name: "Midnight City",
        duration_ms: 244000,
        artists: [{ name: "M83" }],
        album: {
          name: "Hurry Up, We're Dreaming",
          images: [{ url: demoCover() }],
        },
      },
    };
    applyPlayback(demo);
    // gentle synthetic progress
    demoTimer = setInterval(() => {
      if (!state.demo) return;
      if (state.isPlaying) {
        state.localPosBase = (currentPos() + 1000) % state.duration;
        state.syncedAt = performance.now();
      }
    }, 1000);
    requestAnimationFrame(interpolate);
    Visualizer.attach($("viz-canvas"));
    toast("Demo mode. Add your Client ID in js/config.js and reload to go live.");
  }
  function stopDemo() {
    state.demo = false;
    if (demoTimer) clearInterval(demoTimer);
  }

  // A self-contained SVG album cover (data URI) so demo works fully offline.
  function demoCover() {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'>
      <defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>
        <stop offset='0' stop-color='#7b5cff'/><stop offset='1' stop-color='#12d6a0'/>
      </linearGradient></defs>
      <rect width='400' height='400' fill='url(#g)'/>
      <circle cx='200' cy='200' r='120' fill='none' stroke='#ffffff55' stroke-width='2'/>
      <circle cx='200' cy='200' r='80' fill='none' stroke='#ffffff88' stroke-width='2'/>
      <circle cx='200' cy='200' r='16' fill='#0b0c12'/>
    </svg>`;
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  }

  // For demo, override login button to just clear demo + start login.
  // (already wired via beginLogin which will warn if no client id)

  // GO
  window.addEventListener("DOMContentLoaded", boot);
})();
