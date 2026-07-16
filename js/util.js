/* ============================================================================
 * util.js — small helpers: time formatting + album-art color extraction.
 * ========================================================================== */

const Util = (() => {
  function fmtTime(ms) {
    if (ms == null || isNaN(ms) || ms < 0) return "0:00";
    const total = Math.floor(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // Extract a vibrant-ish dominant color + a dark companion from an image URL.
  // Uses a downscaled canvas + a coarse hue histogram, favouring saturated,
  // mid-bright pixels (skips near-black/near-white). CORS-safe: Spotify art is
  // served with permissive CORS, so we request crossOrigin anonymous.
  function paletteFromImage(url) {
    return new Promise((resolve) => {
      const fallback = { accent: [88, 91, 112], dark: [17, 18, 26] };
      if (!url) return resolve(fallback);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = () => resolve(fallback);
      img.onload = () => {
        try {
          const N = 48;
          const c = document.createElement("canvas");
          c.width = N;
          c.height = N;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, N, N);
          const { data } = ctx.getImageData(0, 0, N, N);

          const buckets = {}; // hueBucket -> {r,g,b,count,satSum}
          let best = null;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            const l = (max + min) / 2;
            const sat = max === 0 ? 0 : (max - min) / max;
            if (l < 30 || l > 232) continue;        // skip near-black/white
            if (sat < 0.18) continue;               // skip greys
            const h = rgbToHue(r, g, b);
            const key = Math.round(h / 20);
            const bk =
              buckets[key] || (buckets[key] = { r: 0, g: 0, b: 0, w: 0 });
            const weight = sat * (1 - Math.abs(l - 140) / 200);
            bk.r += r * weight;
            bk.g += g * weight;
            bk.b += b * weight;
            bk.w += weight;
          }
          for (const k in buckets) {
            const bk = buckets[k];
            if (!best || bk.w > best.w) best = bk;
          }
          let accent;
          if (best && best.w > 0) {
            accent = [best.r / best.w, best.g / best.w, best.b / best.w].map(
              Math.round
            );
          } else {
            // fully desaturated art: use average
            let ar = 0, ag = 0, ab = 0, n = 0;
            for (let i = 0; i < data.length; i += 4) {
              ar += data[i]; ag += data[i + 1]; ab += data[i + 2]; n++;
            }
            accent = [ar / n, ag / n, ab / n].map(Math.round);
          }
          accent = boost(accent);
          const dark = accent.map((v) => Math.round(v * 0.16 + 8));
          resolve({ accent, dark });
        } catch (e) {
          resolve(fallback); // tainted canvas / CORS failure
        }
      };
      img.src = url;
    });
  }

  function rgbToHue(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d === 0) h = 0;
    else if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    return h;
  }

  // Nudge a color toward a pleasant accent (lift saturation, cap brightness).
  function boost([r, g, b]) {
    const max = Math.max(r, g, b) || 1;
    const scale = Math.min(1, 210 / max); // don't let it blow out
    let out = [r, g, b].map((v) => v * scale);
    // pull each channel a bit away from the mean to increase saturation
    const mean = (out[0] + out[1] + out[2]) / 3;
    out = out.map((v) => Util.clamp(mean + (v - mean) * 1.35, 0, 255));
    return out.map(Math.round);
  }

  const rgb = (a) => `rgb(${a[0]}, ${a[1]}, ${a[2]})`;
  const rgba = (a, al) => `rgba(${a[0]}, ${a[1]}, ${a[2]}, ${al})`;

  return { fmtTime, clamp, paletteFromImage, rgb, rgba };
})();
