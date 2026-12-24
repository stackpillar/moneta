/* Moneta — default cloud connection.
   These are the *public* project URL and publishable (anon) key of the
   Moneta vault on Supabase. They only identify the project: every byte of
   your ledger is encrypted on this device before it is uploaded, so the
   project can never read it. Users can override them in Settings → Cloud sync. */
window.MONETA_CLOUD = {
  url: 'https://zbteladefqmskfecyexw.supabase.co',
  anonKey: 'sb_publishable_s0ely2dm6vZKqjAyDe6NCg_A1-tK1th',
  label: 'Moneta vault',
};