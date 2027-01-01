-- Keep edits atomic and owner-scoped through the existing water_diary_owner_correct
-- USING / WITH CHECK policy. No new role, table-wide grant or RLS bypass.
grant update (entry_date) on public.health_water_diary to authenticated;
