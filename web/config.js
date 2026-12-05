// Public settings for the app. All three values are safe to publish:
// they are designed to be visible in a web page. Never put a secret,
// service_role key or VAPID private key in this file.
window.APP_CONFIG = {
  // Supabase > Project Settings > API (or "Connect"): Project URL
  SUPABASE_URL: 'https://CHANGE-ME.supabase.co',
  // The "anon" public key or the newer "publishable" key (sb_publishable_...)
  SUPABASE_ANON_KEY: 'CHANGE-ME',
  // Public key printed by: node tools/push.js keys   (same one used in the notification test)
  VAPID_PUBLIC_KEY: 'CHANGE-ME',
  // Shown in the header. Working title until a name is chosen.
  APP_NAME: 'Family'
};
