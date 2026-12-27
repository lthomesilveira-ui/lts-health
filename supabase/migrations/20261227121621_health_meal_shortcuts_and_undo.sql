-- Keep all diary events immutable. Undo is a new event for one owned day.
alter table public.health_meal_diary
  add column meal_slot text check (meal_slot in ('breakfast','lunch','dinner','snack')),
  add column shortcut_name text check (length(btrim(shortcut_name)) between 1 and 64),
  add column reverses uuid,
  add constraint meal_by_day unique (user_id, entry_date, entry_id),
  drop constraint health_meal_diary_kind_check,
  drop constraint meal_diary_payload;
alter table public.health_meal_diary
  add constraint health_meal_diary_kind_check check (kind in ('meal','use_native','use_imported','undo')),
  add constraint undo_reference foreign key (user_id,entry_date,reverses)
    references public.health_meal_diary(user_id,entry_date,entry_id),
  add constraint undo_meal_only check ((kind='undo')=(reverses is not null) and reverses is distinct from entry_id),
  add constraint meal_metadata check (kind='meal' or (meal_slot is null and shortcut_name is null)),
  add constraint meal_diary_payload check (
   jsonb_typeof(items)='array' and octet_length(items::text)<=65536 and
   case when kind='meal' then jsonb_array_length(items) between 1 and 40 and
    not jsonb_path_exists(items, '$[*] ? (@.type() != "object" || !exists(@.food) || @.food.type() != "string" || ((!exists(@.grams) || @.grams.type() != "number" || @.grams <= 0 || @.grams > 10000) && (!exists(@.unitOnly) || @.unitOnly != true || !exists(@.unitCount) || @.unitCount.type() != "number" || @.unitCount <= 0 || @.unitCount > 10000 || !exists(@.unitLabel) || @.unitLabel.type() != "string" || @.unitLabel == "")) || !exists(@.kcal) || @.kcal.type() != "number" || @.kcal < 0 || @.kcal > 20000 || !exists(@.protein) || @.protein.type() != "number" || @.protein < 0 || @.protein > 10000 || !exists(@.carbs) || @.carbs.type() != "number" || @.carbs < 0 || @.carbs > 10000 || !exists(@.fat) || @.fat.type() != "number" || @.fat < 0 || @.fat > 10000)')
   else items='[]'::jsonb and not photo_used end
 );
create unique index reverse_meal_once on public.health_meal_diary(user_id,reverses) where reverses is not null;
grant insert(meal_slot,shortcut_name,reverses) on public.health_meal_diary to authenticated;

-- Suggestions are a private read-only projection, never a meal or a source of daily totals.
create table public.health_meal_suggestions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload)='object' and octet_length(payload::text) <= 524288)
);
alter table public.health_meal_suggestions enable row level security;
revoke all on public.health_meal_suggestions from public,anon,authenticated;
grant select on public.health_meal_suggestions to authenticated;
create policy meal_suggestions_owner_read on public.health_meal_suggestions
  for select to authenticated using ((select auth.uid())=user_id);
