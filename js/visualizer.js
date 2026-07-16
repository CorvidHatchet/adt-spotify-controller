/* ============================================================================
 * visualizer.js — ambient idle-screen canvas.
 *
 * We can't tap the real audio (the panel isn't the player), so the motion is
 * driven by (a) the track's tempo/energy from audio-features when available,
 * else a gentle default, and (b) the live playback position so the animation
 * stays phase-locked to the beat grid. Renders concentric reactive rings + a
 * radial bar spectrum tinted by the album-art accent color.
 *
 * Low-power mode (configure(true)) — for the panel's i.MX6 Solo / Vivante GPU:
 * fewer bars, no per-frame radial gradients, one ring, and a ~30fps cap.
 * ========================================================================== */

const Visualizer = (() => {
  let canvas, ctx, raf = null;
  let accent = [120, 130, 200];
  let bpm = 120;
  let energy = 0.6;
  // A function the host supplies to read current playback position (ms) or null
  let positionFn = () => null;
  let running = false;

  // tuning — adjusted by configure()
  let lowPower = false;
  let bars = 72;
  let rings = 3;
  let minFrameMs = 20;      // ~50 fps default
  let lastFrame = 0;

  function attach(canvasEl) {
    canvas = canvasEl;
    ctx = canvas.getContext("2d");
    window.addEventListener("resize", resize);
  }

  function configure(low) {
    lowPower = !!low;
    bars = lowPower ? 40 : 72;
    rings = lowPower ? 1 : 3;
    minFrameMs = lowPower ? 33 : 20; // 30 vs 50 fps
  }

  function resize() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, lowPower ? 1 : 2);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function setTrack({ accent: a, tempo, energy: e }) {
    if (a) accent = a;
    if (tempo && tempo > 30 && tempo < 260) bpm = tempo;
    if (typeof e === "number") energy = Util.clamp(e, 0.15, 1);
  }

  function start(getPositionMs) {
    if (getPositionMs) positionFn = getPositionMs;
    if (running) return;
    running = true;
    resize();
    const loop = (t) => {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      if (t - lastFrame < minFrameMs) return; // frame-rate throttle
      lastFrame = t;
      draw(t);
    };
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  }

  function draw(t) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    // Beat phase 0..1. Prefer real playback position so it tracks the song.
    const pos = positionFn();
    const beatMs = 60000 / bpm;
    const clock = pos != null ? pos : t;
    const phase = (clock % beatMs) / beatMs;
    const pulse = Math.pow(1 - phase, 2.2); // sharp attack, soft decay

    const cx = w / 2,
      cy = h / 2;
    const base = Math.min(w, h) * 0.16;

    // ---- soft radial glow (skipped in low-power: gradients are costly) ----
    if (!lowPower) {
      const glow = ctx.createRadialGradient(cx, cy, base * 0.2, cx, cy, base * 4);
      glow.addColorStop(0, Util.rgba(accent, 0.28 + 0.22 * pulse * energy));
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = Util.rgba(accent, 0.10 + 0.12 * pulse * energy);
      ctx.beginPath();
      ctx.arc(cx, cy, base * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // ---- concentric pulse rings ------------------------------------------
    for (let i = 0; i < rings; i++) {
      const ringPhase = ((clock / beatMs + i * 0.5) % 3) / 3;
      const r = base + ringPhase * base * 3.4;
      const alpha = (1 - ringPhase) * 0.35;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = Util.rgba(accent, alpha);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // ---- radial bar spectrum ---------------------------------------------
    const tt = t / 1000;
    for (let i = 0; i < bars; i++) {
      const ang = (i / bars) * Math.PI * 2;
      const n =
        0.5 +
        0.5 *
          Math.sin(tt * (1.1 + energy) + i * 0.5) *
          Math.sin(tt * 0.7 + i * 0.21);
      const len = base * (0.55 + (0.9 * n + 0.7 * pulse) * energy);
      const x1 = cx + Math.cos(ang) * base;
      const y1 = cy + Math.sin(ang) * base;
      const x2 = cx + Math.cos(ang) * (base + len);
      const y2 = cy + Math.sin(ang) * (base + len);
      if (lowPower) {
        // flat stroke — no per-bar gradient
        ctx.strokeStyle = Util.rgba(accent, 0.7);
      } else {
        const g = ctx.createLinearGradient(x1, y1, x2, y2);
        g.addColorStop(0, Util.rgba(accent, 0.15));
        g.addColorStop(1, Util.rgba(accent, 0.85));
        ctx.strokeStyle = g;
      }
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // ---- inner disc -------------------------------------------------------
    ctx.beginPath();
    ctx.arc(cx, cy, base * (0.92 + 0.06 * pulse), 0, Math.PI * 2);
    ctx.fillStyle = Util.rgba(accent, 0.10);
    ctx.fill();
  }

  return { attach, configure, start, stop, setTrack };
})();
