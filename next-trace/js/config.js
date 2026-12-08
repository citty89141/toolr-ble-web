// Deployment settings. While any of the three values is empty the app runs in
// demo mode (fake data, no network). Only PUBLIC values belong here: the
// publishable (anon) key is fine, a service_role / secret key must never be put here.
export const config = {
  supabaseUrl: 'https://kvfkjuzldkmjeyyadjty.supabase.co',
  supabaseKey: 'sb_publishable_31qC1-hUBK3lSIexshz_-w_B-nWT6yD',     // publishable key (public by design; grants nothing without sign-in)
  googleClientId: '662512000441-e19aj48riaalgua1tumodvtq6ea79tad.apps.googleusercontent.com',  // Google OAuth web client id (public)
};
