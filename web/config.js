// Public settings for the app. All three values are safe to publish:
// they are designed to be visible in a web page. Never put a secret,
// service_role key or VAPID private key in this file.
window.APP_CONFIG = {
  // Supabase > Project Settings > API (or "Connect"): Project URL
  SUPABASE_URL: 'https://yhlpxxmoyjiespsnjttb.supabase.co',
  // The "anon" public key or the newer "publishable" key (sb_publishable_...)
  SUPABASE_ANON_KEY: 'sb_publishable_Ub6qb1GbaGSLjil67JECxg__skF2utJ',
  // Public key printed by: node tools/push.js keys   (same one used in the notification test)
  VAPID_PUBLIC_KEY: 'BIJhEtyUgB6VLcz4bVkG1cFfdUATGURMLTO5ZdCENp_NkUt4qesbP-Ea9Rf0u_cvzkm4Zt0v8jA1LvOf4rg3pvY',
  // Shown in the header. Working title until a name is chosen.
  APP_NAME: 'Family'
};
