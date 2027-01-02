-- An item in a batch may have a different destination. Keys are the original
-- zero-based item positions. Null means that the whole batch uses meal_slot.
-- This migration only defines metadata and authorizes category changes.
alter table public.health_meal_diary
  add column if not exists item_slots jsonb
    check (item_slots is null or (
      kind = 'meal' and jsonb_typeof(item_slots) = 'object'
      and octet_length(item_slots::text) <= 1024
      and not jsonb_path_exists(item_slots, 'strict $.* ? (@.type() != "string" || (@ != "breakfast" && @ != "lunch" && @ != "dinner" && @ != "snack"))')
    ));

do $policy$
begin
  -- SELECT runs with the caller's existing row policy, separately from the
  -- update policy. Directly querying the same table in USING recurses.
  if to_regprocedure('public.health_meal_is_active_232(uuid)') is null then
    create function public.health_meal_is_active_232(check_id uuid)
    returns boolean language sql stable security invoker set search_path = ''
    as $active$
      select not exists (
        select 1 from public.health_meal_diary as reversal
        where reversal.user_id=(select auth.uid()) and reversal.kind='undo'
          and reversal.reverses=check_id
      );
    $active$;
  end if;
  if not exists (select 1 from pg_policies where schemaname='public'
      and tablename='health_meal_diary' and policyname='meal_owner_move_active_item') then
    create policy meal_owner_move_active_item on public.health_meal_diary
      for update to authenticated
      using (
        (select auth.uid()) = user_id and kind='meal'
        and public.health_meal_is_active_232(entry_id)
      )
      with check (
        (select auth.uid()) = user_id and kind='meal'
        and (item_slots is null or not exists (
          select 1 from jsonb_object_keys(item_slots) as k(pos)
          where k.pos not in (select generate_series(0,jsonb_array_length(items)-1)::text)
        ))
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname='public'
      and tablename='health_meal_diary' and policyname='meal_valid_item_slots_on_insert') then
    create policy meal_valid_item_slots_on_insert on public.health_meal_diary
      as restrictive for insert to authenticated
      with check (item_slots is null or not exists (
        select 1 from jsonb_object_keys(item_slots) as k(pos)
        where k.pos not in (select generate_series(0,jsonb_array_length(items)-1)::text)
      ));
  end if;
end
$policy$;

-- Existing revision inserts must carry the allocation. Neither the original
-- foods, nor the photo flag, owner, date or ID become writable by this grant.
grant insert (item_slots), update (meal_slot,item_slots) on public.health_meal_diary to authenticated;
grant execute on function public.health_meal_is_active_232(uuid) to authenticated;
