// Demo implementation of the data layer: fake data, no network, no DOM.
// The "signed-in person" is a role chosen with the switcher (or window.traceDemo).
import { createDemoBackend, DEMO_ROLES } from './demo-data.js';

const KEY = 'trace.demo.role';

/** storage: anything with getItem/setItem (sessionStorage), or null for memory only. */
export function createDemoImpl(storage = null) {
  let role = (storage && storage.getItem(KEY)) || 'a';
  if (!DEMO_ROLES.some((r) => r.key === role)) role = 'a';
  const listeners = [];
  const backend = createDemoBackend(() => role);
  const setRole = (k) => {
    if (!DEMO_ROLES.some((r) => r.key === k)) throw new Error(`unknown role: ${k}`);
    role = k;
    if (storage) storage.setItem(KEY, k);
    listeners.forEach((f) => f());
  };
  return Object.assign(backend, {
    roles: DEMO_ROLES,
    getRole: () => role,
    setRole,
    resetData() { backend.reset(); listeners.forEach((f) => f()); },
    onChange(f) { listeners.push(f); },
    async signIn() { setRole('a'); },       // demo: "Google sign-in" just picks customer A
    async signOut() { setRole('anon'); },
  });
}
