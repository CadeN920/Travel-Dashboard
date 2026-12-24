// Cloud sync (optional). Paste your Supabase project's URL and anon/publishable
// key here; leave them blank and the app saves only in this browser.
// The anon key is meant to be public: the row-level security rules in
// supabase/setup.sql make sure each account can only see its own trip.
window.WANDERLOG_CONFIG = {
  supabaseUrl: 'https://hjtizbddmpvijktbsswp.supabase.co',
  supabaseAnonKey: 'sb_publishable_ZpyFRFLthpNpOZ9O-P9DmQ_AxaHnAV8',
  // Optional: live concerts, games and shows in Discover > Don't miss.
  // Free "Consumer Key" from developer.ticketmaster.com (My Apps). Like the key
  // above it's meant to be public; only a city's location and your dates are sent.
  ticketmasterKey: '',
};
