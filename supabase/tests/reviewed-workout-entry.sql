\set ON_ERROR_STOP on
begin;
create schema auth;
create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
create table public.health_workouts(
 user_id uuid,source_record_id text,workout_date date,workout_type text,location text,duration_minutes numeric,calories_kcal numeric,
 heart_rate_avg numeric,heart_rate_min numeric,heart_rate_max numeric,muscle_groups text[],sets_by_group jsonb,raw_exercises text,
 source text,confidence text,notes text,record_status text,is_canonical boolean,source_payload jsonb,primary key(user_id,source_record_id));
create table public.health_workout_exercises(
 user_id uuid,source_record_id text,workout_source_record_id text,workout_date date,order_index integer,exercise text,machine text,muscle_group text,sets integer,
 source_text text,source text,confidence text,notes text,source_payload jsonb,primary key(user_id,source_record_id),
 foreign key(user_id,workout_source_record_id) references public.health_workouts);
create table public.health_workout_sets(
 user_id uuid,source_record_id text,workout_source_record_id text,exercise_source_record_id text,workout_date date,exercise_name text,exercise_order integer,set_index integer,
 phase text,weight numeric,weight_unit text,reps_numeric numeric,reps_raw text,source_text text,failure boolean,source text,confidence text,notes text,source_payload jsonb,primary key(user_id,source_record_id),
 foreign key(user_id,workout_source_record_id) references public.health_workouts,foreign key(user_id,exercise_source_record_id) references public.health_workout_exercises);
\ir ../migrations/20261118202400_reviewed_workout_entry.sql
do $qa$
declare
 p jsonb:='{"entry_id":"00000000-0000-4000-8000-000000000031","workout_date":"2024-03-14","workout_type":"Synthetic","start_clock":"09:20","original_text":"Synthetic original","exercises":[{"name":"Exercise A","muscle_group":"A","sets":[{"phase":"working","reps":6,"weight":12.5,"weight_unit":"kg"},{"phase":"rest_pause","reps":1.5,"failure":true}]}]}';
 receipt jsonb; root text; n int;
begin
 begin perform public.health_log_structured_workout(p);raise exception 'accepted signed-out entry';exception when others then if sqlerrm<>'authentication_required' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000041',true);
 receipt:=public.health_log_structured_workout(p);root:=receipt->>'source_record_id';
 if public.health_log_structured_workout(p) is distinct from receipt then raise exception 'retry changed receipt';end if;
 if (select count(*) from public.health_workouts)<>1 or (select count(*) from public.health_workout_sets)<>2 then raise exception 'duplicate';end if;
 if not exists(select from public.health_workouts where source_record_id=root and raw_exercises='Synthetic original' and source_payload->>'reported_start_clock'='09:20' and sets_by_group->>'A'='1') then raise exception 'original or grouping lost';end if;
 if not exists(select from public.health_workout_sets where phase='rest_pause' and reps_numeric=1.5 and failure) then raise exception 'extension or failure lost';end if;
 begin perform public.health_log_structured_workout(p||'{"workout_type":"Changed"}');raise exception 'accepted changed retry';exception when others then if sqlerrm<>'workout_entry_changed' then raise;end if;end;
 perform public.health_log_structured_workout(jsonb_build_object('workout_date','2024-03-14','workout_type','Synthetic text','original_text','An unstructured report','text_only',true,'exercises','[]'::jsonb));
 if not exists(select from public.health_workouts where raw_exercises='An unstructured report') or (select count(*) from public.health_workout_sets)<>2 then raise exception 'raw fallback fabricated sets';end if;
 perform public.health_log_structured_workout((p-'entry_id'-'original_text'-'start_clock'));
 if not exists(select from public.health_workouts where raw_exercises='Exercise A') then raise exception 'legacy input changed';end if;
 select count(*) into n from public.health_workouts;
 begin perform public.health_log_structured_workout((p-'entry_id')||'{"exercises":[{"name":"Bad exercise","sets":[{"reps":"invalid"}]}]}');raise exception 'accepted invalid set';exception when others then if sqlerrm not like 'invalid_reps_at_%' then raise;end if;end;
 if (select count(*) from public.health_workouts)<>n then raise exception 'partial write';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000042',true);
 perform public.health_log_structured_workout(p);
 if (select count(distinct user_id) from public.health_workouts where source_record_id=root)<>2 then raise exception 'owner isolation';end if;
end $qa$;
-- Only in this disposable schema. Exercise the authenticated invoker and
-- reject stale or cross-owner edits even when row-level policies are absent.
alter table public.health_workouts add column id uuid default gen_random_uuid();
alter table public.health_workout_sets add column id uuid default gen_random_uuid();
do $roles$ begin
  if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $roles$;
\ir ../migrations/20261228140000_edit_session_detail.sql
do $check$
declare
 p jsonb:='{"workout_date":"2024-03-14","workout_type":"Synthetic","location":"Sala A","exercises":[{"name":"Voador","sets":[{"phase":"working","reps":4,"weight":25,"weight_unit":"kg","failure":true},{"phase":"drop","reps":2.5,"weight":15,"weight_unit":"kg"}]}]}';
 wid text; sid text; before_row jsonb; other_sets jsonb; result jsonb;
 old_drop jsonb:='{"weight":15,"weight_unit":"kg","reps_numeric":2.5,"reps_raw":"2.5"}';
 new_drop jsonb:='{"weight":17.5,"weight_unit":"kg","reps_numeric":3.5}';
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000051',true);
 wid:=public.health_log_structured_workout(p)->>'source_record_id';
 sid:=wid||':set:01:02';
 select to_jsonb(w)-'location' into strict before_row from public.health_workouts w where source_record_id=wid;
 select to_jsonb(s) into strict other_sets from public.health_workout_sets s where workout_source_record_id=wid and phase='working';
 result:=public.health_edit_session_detail(wid,null,'{"location":"Sala A"}','{"location":"Sala B"}');
 if result->>'location' is distinct from 'Sala B' then raise exception 'location not changed';end if;
 result:=public.health_edit_session_detail(wid,sid,old_drop,new_drop);
 if not result @> '{"ok":true,"weight":17.5,"weight_unit":"kg","reps_numeric":3.5,"reps_raw":"3.5"}' then raise exception 'wrong drop'; end if;
 if before_row is distinct from (select to_jsonb(w)-'location' from public.health_workouts w where source_record_id=wid)
    or other_sets is distinct from (select to_jsonb(s) from public.health_workout_sets s where workout_source_record_id=wid and phase='working') then raise exception 'unrelated fields changed'; end if;
 begin perform public.health_edit_session_detail(wid,null,'{"location":"Sala A"}','{"location":"Sala C"}');raise exception 'accepted stale location'; exception when others then if sqlerrm<>'session_changed' then raise;end if;end;
 begin perform public.health_edit_session_detail(wid,sid,old_drop,new_drop);raise exception 'accepted stale drop'; exception when others then if sqlerrm<>'drop_changed' then raise;end if;end;
 begin perform public.health_edit_session_detail(wid,wid||':set:01:01',old_drop,new_drop);raise exception 'accepted main set';exception when others then if sqlerrm<>'drop_unavailable' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000052',true);
 begin perform public.health_edit_session_detail(wid,null,'{"location":"Sala B"}','{"location":"other"}');raise exception 'cross-account change';exception when others then if sqlerrm<>'session_unavailable' then raise;end if;end;
end $check$;
create table public.health_workout_source_evidence (
 user_id uuid,workout_source_record_id text,workout_date date,
 foreign key(user_id,workout_source_record_id) references public.health_workouts);
\ir ../migrations/20270101121548_workout_day_time.sql
do $move$
declare
 p jsonb:='{"entry_id":"00000000-0000-4000-8000-000000000061","workout_date":"2024-03-07","workout_type":"Synthetic","start_clock":"12:30","exercises":[{"name":"A","sets":[{"weight":20,"reps":8}]}]}';
 prev jsonb:='{"workout_date":"2024-03-07","reported_start_clock":"12:30","location":null}';
 wanted jsonb:='{"workout_date":"2024-03-06","reported_start_clock":"14:45","location":"Test"}';
 create_receipt jsonb; edited jsonb; wid text;
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000062',true);
 create_receipt:=public.health_log_structured_workout(p);
 wid:=create_receipt->>'source_record_id';
 insert into public.health_workout_source_evidence values(auth.uid(),wid,'2024-03-07');
 edited:=public.health_edit_session_day(wid,prev,wanted);
 if not edited @> wanted or edited->>'source_record_id' is distinct from wid
   or public.health_edit_session_day(wid,prev,wanted) is distinct from edited
   or public.health_log_structured_workout(p) is distinct from create_receipt then
   raise exception 'non-idempotent session day edit';
 end if;
 if (select count(*) from public.health_workouts where user_id=auth.uid())<>1
   or not exists(select from public.health_workouts where source_record_id=wid and workout_date='2024-03-06' and source_payload->>'reported_start_clock'='14:45' and location='Test')
   or not exists(select from public.health_workout_exercises where workout_source_record_id=wid and workout_date='2024-03-06')
   or not exists(select from public.health_workout_sets where workout_source_record_id=wid and workout_date='2024-03-06' and weight=20 and reps_numeric=8)
   or not exists(select from public.health_workout_source_evidence where workout_source_record_id=wid and workout_date='2024-03-06')
   then raise exception 'missing or duplicated workout details after move'; end if;
 begin perform public.health_edit_session_day(wid,prev,prev);raise exception 'stale date accepted';exception when others then if sqlerrm<>'session_changed' then raise;end if;end;
 begin perform public.health_edit_session_day(wid,wanted,prev||'{"workout_date":"9999-12-31"}');raise exception 'future date accepted';exception when others then if sqlerrm<>'invalid_workout_date' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000063',true);
 begin perform public.health_edit_session_day(wid,wanted,prev);raise exception 'another owner moved a session';exception when others then if sqlerrm<>'session_unavailable' then raise;end if;end;
end $move$;
rollback;
