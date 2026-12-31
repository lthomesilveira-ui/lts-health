-- Operational result of the dated Flow diary check, separate from AccessLink.
-- No tokens, provider payloads, error text, identifiers from Polar or readings.
create table public.health_polar_total_sync_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  checked_at timestamptz not null default now(),
  status text not null check (status in (
    'authorization_error','login_required','source_unavailable','date_mismatch',
    'no_reading','save_error','partial','ok'
  ))
);
alter table public.health_polar_total_sync_status enable row level security;
revoke all on public.health_polar_total_sync_status from public, anon, authenticated;
grant select on public.health_polar_total_sync_status to authenticated;
grant select,insert,update on public.health_polar_total_sync_status to service_role;
create policy "Owner reads own Flow diary status" on public.health_polar_total_sync_status
  for select to authenticated using (user_id = (select auth.uid()));
