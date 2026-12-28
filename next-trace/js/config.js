// Deployment settings. While any of the three values is empty the app runs in
// demo mode (fake data, no network). Only PUBLIC values belong here: the
// publishable (anon) key is fine, a service_role / secret key must never be put here.
export const config = {
  supabaseUrl: 'https://kvfkjuzldkmjeyyadjty.supabase.co',
  supabaseKey: 'sb_publishable_31qC1-hUBK3lSIexshz_-w_B-nWT6yD',     // publishable key (public by design; grants nothing without sign-in)
  // One sign-in for this site and the ToolR App when both are served from the same origin: the App keeps its
  // Supabase session under this localStorage key (toolsb app/js/auth-core.js SESSION_KEY), and its copy of the
  // members row under appMemberKey (CACHE_KEY). Empty = this site keeps a session of its own.
  authStorageKey: 'toolr-auth-session',
  appMemberKey: 'toolr-auth-member',
  // Photos of a report: the Apps Script of the ToolR App (toolsb app/tools/drive-upload.gs, …/exec), a version with the
  // actions issuephoto / issuephotoget. Empty = no photo fields on the pages.
  photoScriptUrl: 'https://script.google.com/macros/s/AKfycbzM_kgkutVMCa6XcsN8nF8wypIYvjTnfXyQVURpfIxoAlGJjsP9WtKeRAIui1vZd_wgmQ/exec',
  googleClientId: '662512000441-e19aj48riaalgua1tumodvtq6ea79tad.apps.googleusercontent.com',  // Google OAuth web client id (public)
};
