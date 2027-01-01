-- One-use scheduler tickets are independent from the AccessLink hourly job.
create table health_internal.polar_daily_ticket(
  singleton boolean primary key default true check (singleton),
  ticket_hash text not null, issued_at timestamptz not null, consumed_at timestamptz
);
create table health_internal.polar_daily_runs(
  user_id uuid not null references auth.users(id) on delete cascade,
  checked_at timestamptz not null default now(), day date not null,
  outcome text not null, provider_http smallint, attempts smallint not null,
  renewed boolean not null, primary key (user_id,checked_at,day)
);
alter table health_internal.polar_daily_ticket enable row level security;
alter table health_internal.polar_daily_runs enable row level security;
revoke all on health_internal.polar_daily_ticket,health_internal.polar_daily_runs from public,anon,authenticated,service_role;

create or replace function health_internal.enqueue_polar_daily() returns bigint
language plpgsql security invoker set search_path='' as $$
declare ticket text;
begin
  if not exists(select 1 from health_internal.polar_schedule_config where singleton and enabled)
     or not exists(select 1 from public.health_polar_connections) then return null; end if;
  ticket:=encode(extensions.gen_random_bytes(32),'hex');
  insert into health_internal.polar_daily_ticket(singleton,ticket_hash,issued_at)
    values(true,encode(extensions.digest(ticket,'sha256'),'hex'),clock_timestamp())
    on conflict(singleton) do update set ticket_hash=excluded.ticket_hash,issued_at=excluded.issued_at,consumed_at=null
    where polar_daily_ticket.consumed_at is not null or polar_daily_ticket.issued_at<now()-interval '5 minutes';
  if not found then return null;end if;
  return net.http_post(url:='https://plztdqyuqcjohiimudnr.supabase.co/functions/v1/health-polar-daily',
    headers:=jsonb_build_object('Content-Type','application/json','x-lts-daily',ticket),
    body:='{}'::jsonb,timeout_milliseconds:=140000);
end $$;
revoke all on function health_internal.enqueue_polar_daily() from public,anon,authenticated,service_role;

create or replace function public.health_polar_claim_daily(p_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update health_internal.polar_daily_ticket set consumed_at=clock_timestamp()
   where singleton and ticket_hash=p_hash and consumed_at is null
     and issued_at between clock_timestamp()-interval '5 minutes' and clock_timestamp()
     and exists(select 1 from health_internal.polar_schedule_config where singleton and enabled);
  return found;
end $$;
revoke all on function public.health_polar_claim_daily(text) from public,anon,authenticated;
grant execute on function public.health_polar_claim_daily(text) to service_role;
