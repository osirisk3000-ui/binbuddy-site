/* Public Supabase settings. The publishable (anon) key is designed to be public; security comes from the database rules (RLS) in schema.sql.
   NEVER put the service_role / secret key or the database password in this repo. */
window.BB_CONFIG={url:"https://mnkjlwardfumltwrmyyu.supabase.co",key:"sb_publishable_7B4V25voq-tR0SpTezGceQ_pmSIERkY",
  /* Optional: the sensor's LAN address for the fast direct feed. Leave "" to use
     http://binbuddy.local; put its IP here if .local doesn't resolve, e.g. "http://192.168.1.50". */
  local:"",
  /* Turn a button on only AFTER you enabled that provider in Supabase (see supabase/SETUP.md, "Sign in with Google"). */
  providers:{google:false,apple:false}};
