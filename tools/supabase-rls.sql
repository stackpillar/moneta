-- Moneta vault lockdown.
-- Run this in: Supabase dashboard -> your project (zbteladefqmskfecyexw)
--              -> SQL Editor -> New query -> paste -> Run.
--
-- WHY
-- Row Level Security was disabled on public.moneta_vaults, so anyone holding
-- the project URL and the publishable key could list every row, read every
-- vault's ciphertext, and delete or overwrite any of them. The fix uses a
-- capability header: a vault's id is SHA-256(username + password), so sending
-- it as the x-vault header proves knowledge of the password pair. The policies
-- below allow exactly the row named by that header — nothing else.
--
-- ORDER MATTERS. Run PART 1 now (harmless while RLS is off). Only run PART 2
-- (enable RLS) after your phone AND your computer are both on Moneta 1.8.8 or
-- newer and syncing normally — older builds do not send the header and would
-- be locked out of their own vault the moment RLS switched on.

-- --------------------------------------------------------------------------
-- PART 1: the policies (safe to run any time). Drop first so re-running is fine.
-- --------------------------------------------------------------------------

drop policy if exists "vault read own row"   on public.moneta_vaults;
drop policy if exists "vault insert own row" on public.moneta_vaults;
drop policy if exists "vault update own row" on public.moneta_vaults;
drop policy if exists "vault delete own row" on public.moneta_vaults;

-- True when the caller named this exact row in the x-vault header, or when the
-- row is the public update manifest (world-readable by design: it only carries
-- version numbers and download URLs, never ledger data).
create or replace function public.moneta_can_access(row_id text)
returns boolean
language sql
stable
as $$
  select row_id = 'update-manifest'
      or row_id = nullif(current_setting('request.headers', true)::json->>'x-vault', '')
$$;

grant execute on function public.moneta_can_access(text) to anon, authenticated;

create policy "vault read own row"
  on public.moneta_vaults for select to anon, authenticated
  using (public.moneta_can_access(id));

create policy "vault insert own row"
  on public.moneta_vaults for insert to anon, authenticated
  with check (public.moneta_can_access(id));

create policy "vault update own row"
  on public.moneta_vaults for update to anon, authenticated
  using (public.moneta_can_access(id))
  with check (public.moneta_can_access(id));

create policy "vault delete own row"
  on public.moneta_vaults for delete to anon, authenticated
  using (public.moneta_can_access(id));

-- --------------------------------------------------------------------------
-- PART 2: switch RLS on. UNCOMMENT AND RUN ONLY AFTER every device you use
-- is on 1.8.8+ and syncing. From that moment an anonymous caller without the
-- matching header can neither list, read, write nor delete any vault row.
-- --------------------------------------------------------------------------

-- alter table public.moneta_vaults enable row level security;

-- --------------------------------------------------------------------------
-- PART 3 (optional, later): stop anyone forging the update manifest.
-- The manifest row stays world-writable by anyone who sends the header,
-- which is inherited from how publishing works today. To lock it down:
--   1. In Project Settings -> API, copy the service_role key (secret!).
--   2. For future publishes only, set it in your shell before running the
--      publish tools:  $env:SUPABASE_SERVICE_KEY = '<service role key>'
--      (tools/publish-apk.js and tools/publish-update.js read it when set.)
--   3. Replace the insert/update policies above with versions whose check is
--        (id <> 'update-manifest' and public.moneta_can_access(id))
--        or auth.role() = 'service_role'
--      and re-run Part 1's drops/creates with that expression.
-- Never ship the service_role key inside the app.
-- --------------------------------------------------------------------------
