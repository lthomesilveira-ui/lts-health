-- Additive, isolated from all imported observations and ingestion jobs.
create table public.health_water_diary (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 scope text not null default 'live' check (scope = 'live' or scope ~ '^qa-[a-f0-9-]{36}$'),
 entry_id uuid not null,
 entry_date date not null,
 kind text not null check (kind in ('drink','use_manual','use_imported')),
 volume_ml integer not null check ((kind = 'drink' and volume_ml between 0 and 100000) or (kind <> 'drink' and volume_ml = 0)),
 created_at timestamptz not null default now(),
 primary key (user_id,scope,entry_id)
);
create index health_water_diary_day_idx on public.health_water_diary(user_id,scope,entry_date);
alter table public.health_water_diary enable row level security;
revoke all on public.health_water_diary from public,anon,authenticated;
grant select,insert,update(volume_ml),delete on public.health_water_diary to authenticated;
create policy water_diary_owner_read on public.health_water_diary for select to authenticated using ((select auth.uid())=user_id);
create policy water_diary_owner_insert on public.health_water_diary for insert to authenticated with check ((select auth.uid())=user_id);
create policy water_diary_owner_correct on public.health_water_diary for update to authenticated using ((select auth.uid())=user_id and kind='drink') with check ((select auth.uid())=user_id and kind='drink');
create policy water_diary_owner_qa_cleanup on public.health_water_diary for delete to authenticated using ((select auth.uid())=user_id and scope like 'qa-%');
