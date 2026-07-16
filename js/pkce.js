/* ============================================================================
 * pkce.js — Authorization Code + PKCE helpers (no client secret required).
 * Everything here is browser-native crypto; no dependencies.
 * ========================================================================== */

const PKCE = (() => {
  const b64url = (bytes) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

  function randomString(len = 64) {
    const chars =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, (n) => chars[n % chars.length]).join("");
  }

  async function challengeFromVerifier(verifier) {
    const data = new TextEncoder().encode(verifier);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return b64url(digest);
  }

  return { randomString, challengeFromVerifier, b64url };
})();
