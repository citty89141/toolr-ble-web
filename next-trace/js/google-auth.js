// Google sign-in by full-page redirect (implicit id_token flow).
// Verified once against the real Google / Supabase on 2026-12-08 (one sign-in by the owner,
// device not recorded; the iPhone browser is still to be tried). The pure parts have unit tests.
// Why redirect and not a popup: popups are blocked in the iPhone browser these users have.
// Why two nonces: Google must get the SHA-256 hex digest of the nonce, Supabase needs
// the RAW nonce (it hashes it itself and compares with the token's nonce claim).

export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const K = { state: 'trace.oauth.state', nonce: 'trace.oauth.nonce', back: 'trace.oauth.back' };

export function randomString(bytes = 16) {
  const a = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function sha256Hex(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** The app's own folder URL (no query, no hash, no trailing index.html). */
export function appFolderUrl(href) {
  const u = new URL(href);
  return u.origin + u.pathname.replace(/index\.html$/i, '');
}
export function buildAuthUrl({ clientId, redirectUri, state, nonceHash }) {
  const p = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'id_token',
    scope: 'openid email profile', prompt: 'select_account', state, nonce: nonceHash,
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${p}`;
}
/** '#id_token=..&state=..' -> { id_token, state, error } (strings or null) */
export function parseFragment(hash) {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  return { id_token: p.get('id_token'), state: p.get('state'), error: p.get('error') };
}
/** True when the fragment is a Google return rather than one of our '#/route' links. */
export const isOAuthReturn = (hash) => /^#(.*&)?(id_token|error)=/.test(String(hash || ''));
/** state must match what we stored before leaving. */
export function checkState(expected, got) {
  return !!expected && !!got && expected === got;
}

/** Leave the page for Google. storage = sessionStorage, loc = window.location. */
export async function beginSignIn({ clientId, storage, loc }) {
  const state = randomString(16);
  const rawNonce = randomString(16);
  storage.setItem(K.state, state);
  storage.setItem(K.nonce, rawNonce);              // the RAW nonce stays here
  storage.setItem(K.back, loc.hash || '#/');
  const url = buildAuthUrl({
    clientId, redirectUri: appFolderUrl(loc.href), state,
    nonceHash: await sha256Hex(rawNonce),          // Google gets the digest
  });
  loc.assign(url);
}
/**
 * Call on page load. Returns null when this is not an OAuth return, otherwise
 * { idToken, rawNonce, back } or { error }. Always consumes the stored values.
 * The caller removes the fragment from the address bar right away.
 */
export function finishSignIn({ hash, storage }) {
  if (!isOAuthReturn(hash)) return null;
  const f = parseFragment(hash);
  const state = storage.getItem(K.state), rawNonce = storage.getItem(K.nonce), back = storage.getItem(K.back) || '#/';
  storage.removeItem(K.state); storage.removeItem(K.nonce); storage.removeItem(K.back);
  if (f.error) return { error: f.error };
  if (!checkState(state, f.state)) return { error: 'state_mismatch' };
  if (!f.id_token || !rawNonce) return { error: 'missing_token' };
  return { idToken: f.id_token, rawNonce, back };
}
