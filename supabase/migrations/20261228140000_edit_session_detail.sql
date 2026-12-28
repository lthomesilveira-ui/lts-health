-- Edit a single manual location or drop, retaining the original entry and receipt.
-- The caller's privileges and RLS apply. A stale editor must reread before saving.
create function public.health_edit_session_detail(
  p_workout_id text, p_set_id text, p_before jsonb, p_after jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  session_row public.health_workouts%rowtype;
  set_row public.health_workout_sets%rowtype;
  place text;
  load_value numeric;
  rep_count numeric;
  unit_name text;
begin
  if owner_id is null then raise exception 'authentication_required'; end if;
  if jsonb_typeof(p_before) is distinct from 'object' or
     jsonb_typeof(p_after) is distinct from 'object' then raise exception 'invalid_edit'; end if;
  select * into session_row from public.health_workouts
    where user_id=owner_id and source_record_id=p_workout_id
      and source_record_id like 'manual-structured:%'
      and is_canonical and record_status='validated'
    for update;
  if not found then raise exception 'session_unavailable'; end if;

  if p_set_id is null then
    if p_before is distinct from jsonb_build_object('location',session_row.location)
      then raise exception 'session_changed'; end if;
    if jsonb_typeof(p_after->'location') is distinct from 'string' or
       (p_after-'location') <> '{}'::jsonb then raise exception 'invalid_location'; end if;
    place := nullif(btrim(p_after->>'location'),'');
    if length(place)>120 or place ~ '[[:cntrl:]]' then raise exception 'invalid_location'; end if;
    update public.health_workouts set location=place where id=session_row.id and user_id=owner_id;
    if not found then raise exception 'session_unavailable'; end if;
    return jsonb_build_object('ok',true,'location',place);
  end if;

  select * into set_row from public.health_workout_sets
    where user_id=owner_id and source_record_id=p_set_id and phase='drop'
      and workout_source_record_id=session_row.source_record_id and workout_date=session_row.workout_date
    for update;
  if not found then raise exception 'drop_unavailable'; end if;
  if not (p_before ?& array['weight','weight_unit','reps_numeric','reps_raw'])
     or (p_before->>'weight')::numeric is distinct from set_row.weight
     or p_before->>'weight_unit' is distinct from set_row.weight_unit
     or (p_before->>'reps_numeric')::numeric is distinct from set_row.reps_numeric
     or p_before->>'reps_raw' is distinct from set_row.reps_raw then raise exception 'drop_changed'; end if;
  if (p_after - array['weight','weight_unit','reps_numeric']) <> '{}'::jsonb or
     jsonb_typeof(p_after->'weight') is distinct from 'number' or
     jsonb_typeof(p_after->'reps_numeric') is distinct from 'number'
     then raise exception 'invalid_drop'; end if;
  load_value := (p_after->>'weight')::numeric;
  rep_count := (p_after->>'reps_numeric')::numeric;
  unit_name := p_after->>'weight_unit';
  if load_value<=0 or load_value>10000 or rep_count<=0 or rep_count>1000 or
     round(load_value,3)<>load_value or round(rep_count,3)<>rep_count or
     unit_name is null or unit_name not in ('kg','lb','plate_index','unitless')
     then raise exception 'invalid_drop'; end if;
  update public.health_workout_sets set weight=load_value, weight_unit=unit_name,
    reps_numeric=rep_count, reps_raw=case when rep_count=set_row.reps_numeric and set_row.reps_raw is not null
      then set_row.reps_raw else rep_count::text end
    where user_id=owner_id and id=set_row.id returning * into set_row;
  if not found then raise exception 'drop_unavailable'; end if;
  return jsonb_build_object('ok',true,'weight',set_row.weight,'weight_unit',set_row.weight_unit,
    'reps_numeric',set_row.reps_numeric,'reps_raw',set_row.reps_raw);
end;
$function$;
revoke all on function public.health_edit_session_detail(text,text,jsonb,jsonb) from public,anon;
grant execute on function public.health_edit_session_detail(text,text,jsonb,jsonb) to authenticated;
