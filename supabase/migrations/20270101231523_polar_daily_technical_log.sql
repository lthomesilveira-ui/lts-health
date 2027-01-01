-- Append only operational outcomes. No provider body, credentials or readings.
grant insert on health_internal.polar_daily_runs to service_role;
create or replace function public.health_polar_daily_log(p_user uuid,p_day date,p_result text,p_http int,p_attempts int,p_renewed boolean)
returns void language sql security invoker set search_path='' as $$
  insert into health_internal.polar_daily_runs(user_id,day,outcome,provider_http,attempts,renewed)
  select p_user,p_day,p_result,p_http,p_attempts,p_renewed
  where p_result in ('verified','inserted','updated','corroborated','no_reading','authorization_error','source_unavailable','save_error','date_mismatch','busy')
    and p_attempts between 0 and 6 and p_day between (now() at time zone 'America/Sao_Paulo')::date-4 and (now() at time zone 'America/Sao_Paulo')::date;
$$;
revoke all on function public.health_polar_daily_log(uuid,date,text,int,int,boolean) from public,anon,authenticated;
grant execute on function public.health_polar_daily_log(uuid,date,text,int,int,boolean) to service_role;
