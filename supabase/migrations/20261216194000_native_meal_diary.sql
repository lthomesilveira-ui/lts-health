-- One row per deliberate confirmation. The app keeps the picture on the device.
-- Competing daily totals are selected by day, independently from the import pipeline.
create table public.health_meal_diary (
 user_id uuid not null default auth.uid(),
 entry_id uuid not null,
 entry_date date not null,
 kind text not null check (kind in ('meal','use_native','use_imported')),
 items jsonb not null default '[]'::jsonb,
 photo_used boolean not null default false,
 created_at timestamptz not null default now(),
 primary key (user_id,entry_id),
 constraint meal_diary_owner_fk foreign key (user_id) references auth.users(id)
    on delete cascade deferrable initially immediate,
 constraint meal_diary_payload check (
   jsonb_typeof(items)='array' and octet_length(items::text)<=65536 and
   case when kind='meal' then jsonb_array_length(items) between 1 and 40 and
    not jsonb_path_exists(items, '$[*] ? (@.type() != "object" || !exists(@.food) || @.food.type() != "string" || !exists(@.grams) || @.grams.type() != "number" || @.grams <= 0 || @.grams > 10000 || !exists(@.kcal) || @.kcal.type() != "number" || @.kcal < 0 || @.kcal > 20000 || !exists(@.protein) || @.protein.type() != "number" || @.protein < 0 || @.protein > 10000 || !exists(@.carbs) || @.carbs.type() != "number" || @.carbs < 0 || @.carbs > 10000 || !exists(@.fat) || @.fat.type() != "number" || @.fat < 0 || @.fat > 10000)')
   else items='[]'::jsonb and not photo_used end
 )
);
create index health_meal_diary_day_idx on public.health_meal_diary(user_id,entry_date);
alter table public.health_meal_diary enable row level security;
revoke all on public.health_meal_diary from public, anon, authenticated;
grant select,insert(user_id,entry_id,entry_date,kind,items,photo_used) on public.health_meal_diary to authenticated;
create policy meal_diary_owner_read on public.health_meal_diary for select to authenticated
 using ((select auth.uid())=user_id);
create policy meal_diary_owner_insert on public.health_meal_diary for insert to authenticated
 with check ((select auth.uid())=user_id and entry_date <= (now() at time zone 'America/Sao_Paulo')::date);
