// Deployment settings. While any of the three values is empty the app runs in
// demo mode (fake data, no network). Only PUBLIC values belong here: the
// publishable (anon) key is fine, a service_role / secret key must never be put here.
export const config = {
  supabaseUrl: '',
  supabaseKey: '',     // publishable key
  googleClientId: '',  // Google OAuth web client id
};
