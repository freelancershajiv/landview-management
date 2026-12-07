-- Skip idle HTTP cron calls without changing schedules or access credentials.
do $migration$
declare
  r record;
  guard text;
  changed integer := 0;
begin
  for r in select jobid,jobname,schedule,command,active from cron.job
    where jobname in ('landview-todo-reminders-5min','landview-todo-recurring-15min')
  loop
    if not r.active or r.command !~ 'as request_id;[[:space:]]*$'
       or r.command !~ 'select net\.http_get\(' then
      raise exception 'Unexpected cron definition: %',r.jobname;
    end if;
    if r.jobname='landview-todo-reminders-5min' then
      if r.schedule<>'*/5 * * * *' or position('/api/cron/todo-reminders' in r.command)=0 then raise exception 'Reminder job drift'; end if;
      guard := 'where exists (select 1 from public.todo_items where reminder_enabled is true and status is distinct from ''Done'')';
    else
      if r.schedule<>'*/15 * * * *' or position('/api/cron/todo-recurring' in r.command)=0 then raise exception 'Recurring job drift'; end if;
      guard := 'where exists (select 1 from public.todo_templates where is_active is distinct from false and recurrence_enabled is true and next_run_date <= (now() at time zone ''Asia/Dhaka'')::date)';
    end if;
    perform cron.alter_job(r.jobid,command := regexp_replace(r.command,';[[:space:]]*$',' ' || guard || ';'));
    changed := changed+1;
  end loop;
  if changed<>2 then raise exception 'Expected two existing cron jobs, found %',changed; end if;
end
$migration$;
