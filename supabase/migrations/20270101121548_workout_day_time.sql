-- A date correction keeps the canonical workout ID and every child ID.
-- Original text, imported source records, entry receipt and retry key stay intact.
create or replace function public.health_edit_session_day(
  p_workout_id text, p_before jsonb, p_after jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  w public.health_workouts%rowtype;
  target_date date;
  target_clock text;
  target_location text;
  observed jsonb;
  requested jsonb;
begin
  if owner_id is null then raise exception 'authentication_required'; end if;
  if jsonb_typeof(p_before) is distinct from 'object'
    or jsonb_typeof(p_after) is distinct from 'object'
    or not (p_after ?& array['workout_date','reported_start_clock','location'])
    or p_after-array['workout_date','reported_start_clock','location'] <> '{}'::jsonb
    or jsonb_typeof(p_after->'workout_date') <> 'string'
    or jsonb_typeof(p_after->'reported_start_clock') not in ('string','null')
    or jsonb_typeof(p_after->'location') not in ('string','null') then
    raise exception 'invalid_session_edit';
  end if;
  if (p_after->>'workout_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'invalid_workout_date';
  end if;
  target_date := (p_after->>'workout_date')::date;
  if target_date > (current_timestamp at time zone 'America/Sao_Paulo')::date then
    raise exception 'invalid_workout_date';
  end if;
  target_clock := nullif(p_after->>'reported_start_clock','');
  if target_clock is not null and target_clock !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'invalid_workout_clock';
  end if;
  target_location := nullif(btrim(p_after->>'location'),'');
  if length(target_location)>120 or target_location ~ '[[:cntrl:]]' then
    raise exception 'invalid_location';
  end if;

  select * into w from public.health_workouts
   where user_id=owner_id and source_record_id=p_workout_id
     and source_record_id ~* '^manual-structured:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     and is_canonical and record_status='validated'
   for update;
  if not found then raise exception 'session_unavailable'; end if;

  observed := jsonb_build_object('workout_date',w.workout_date,
     'reported_start_clock',w.source_payload->>'reported_start_clock','location',w.location);
  requested := jsonb_build_object('workout_date',target_date,
     'reported_start_clock',target_clock,'location',target_location);
  -- A lost acknowledgment may be retried after the first transaction committed.
  if observed is distinct from requested then
    if observed is distinct from p_before then raise exception 'session_changed'; end if;
    update public.health_workouts
       set workout_date=target_date, location=target_location,
           source_payload=case when target_clock is null then source_payload-'reported_start_clock'
             else jsonb_set(coalesce(source_payload,'{}'::jsonb),'{reported_start_clock}',to_jsonb(target_clock)) end
     where user_id=owner_id and id=w.id;
    if not found then raise exception 'session_unavailable'; end if;
    if target_date<>w.workout_date then
      update public.health_workout_exercises set workout_date=target_date
        where user_id=owner_id and workout_source_record_id=p_workout_id;
      update public.health_workout_sets set workout_date=target_date
        where user_id=owner_id and workout_source_record_id=p_workout_id;
      -- This is the local evidence link, not the imported device measurement.
      update public.health_workout_source_evidence set workout_date=target_date
        where user_id=owner_id and workout_source_record_id=p_workout_id;
      if exists (select 1 from public.health_workout_exercises
                  where user_id=owner_id and workout_source_record_id=p_workout_id and workout_date is distinct from target_date)
        or exists (select 1 from public.health_workout_sets
                  where user_id=owner_id and workout_source_record_id=p_workout_id and workout_date is distinct from target_date)
        or exists (select 1 from public.health_workout_source_evidence
                  where user_id=owner_id and workout_source_record_id=p_workout_id and workout_date is distinct from target_date) then
        raise exception 'incomplete_workout_move';
      end if;
    end if;
  end if;
  return requested || jsonb_build_object('ok',true,'source_record_id',p_workout_id);
end;
$function$;
revoke all on function public.health_edit_session_day(text,jsonb,jsonb) from public,anon;
grant execute on function public.health_edit_session_day(text,jsonb,jsonb) to authenticated;
