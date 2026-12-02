begin;
create table if not exists public.whatsapp_session_leases (
 session_id text primary key, owner_id uuid not null, expires_at timestamptz not null,
 last_heartbeat_at timestamptz not null default now(), connection_state text not null default 'connecting',
 state_changed_at timestamptz not null default now(), last_connected_at timestamptz, last_disconnect_at timestamptz
);
create table if not exists public.whatsapp_session_health_events (
 id bigint generated always as identity primary key, session_id text not null, event text not null,
 created_at timestamptz not null default now()
);
create index if not exists whatsapp_session_health_recent_idx on public.whatsapp_session_health_events(session_id,created_at desc);
alter table public.whatsapp_session_leases enable row level security;
alter table public.whatsapp_session_health_events enable row level security;
revoke all on public.whatsapp_session_leases,public.whatsapp_session_health_events from public,anon,authenticated;
create or replace function public.landview_whatsapp_session_control(p_action text,p_session text,p_owner uuid,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.whatsapp_session_leases%rowtype; t timestamptz; st text; result jsonb; item jsonb; k text;
begin
 if p_action='diagnostics' then
  select coalesce(jsonb_agg(to_jsonb(d) order by d.session_id),'[]'::jsonb) into result from (
   select a.session_id,a.connection_state,a.state_changed_at,a.last_connected_at,a.last_disconnect_at,a.last_heartbeat_at,a.expires_at,
    a.expires_at>clock_timestamp() as lease_active,
    (select count(*) from public.whatsapp_session_health_events e where e.session_id=a.session_id and e.created_at>clock_timestamp()-interval '24 hours' and e.event='open') as connections_24h,
    (select count(*) from public.whatsapp_session_health_events e where e.session_id=a.session_id and e.created_at>clock_timestamp()-interval '24 hours' and e.event in ('disconnected','conflict_backoff','logged_out','error','lease_lost')) as disconnects_24h,
    (select count(*) from public.whatsapp_session_health_events e where e.session_id=a.session_id and e.created_at>clock_timestamp()-interval '24 hours' and e.event='conflict_backoff') as conflicts_24h,
    (select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc),'[]'::jsonb) from (select e.event,e.created_at from public.whatsapp_session_health_events e where e.session_id=a.session_id order by e.created_at desc limit 12) h) as recent_events
   from public.whatsapp_session_leases a
  ) d;
  return result;
 end if;
 if p_session is null or length(p_session)>160 or p_session !~ '^[A-Za-z0-9_-]+$' or p_owner is null then raise exception 'Invalid session ownership request'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_session,0));
 t:=clock_timestamp();
 select * into l from public.whatsapp_session_leases where session_id=p_session for update;
 if p_action='acquire' then
  if found and l.owner_id<>p_owner and l.expires_at>t then return jsonb_build_object('owned',false,'retryAfterMs',greatest(1000,ceil(extract(epoch from(l.expires_at-t))*1000)::integer)); end if;
  insert into public.whatsapp_session_leases(session_id,owner_id,expires_at,last_heartbeat_at,connection_state,state_changed_at)
   values(p_session,p_owner,t+interval '75 seconds',t,'connecting',t)
   on conflict(session_id) do update set owner_id=p_owner,expires_at=t+interval '75 seconds',last_heartbeat_at=t,
    connection_state=case when whatsapp_session_leases.owner_id<>p_owner then 'connecting' else whatsapp_session_leases.connection_state end,
    state_changed_at=case when whatsapp_session_leases.owner_id<>p_owner then t else whatsapp_session_leases.state_changed_at end;
  if l.owner_id is distinct from p_owner or l.expires_at<=t then insert into public.whatsapp_session_health_events(session_id,event) values(p_session,'lease_acquired'); end if;
  return jsonb_build_object('owned',true);
 end if;
 if not found or l.owner_id<>p_owner or l.expires_at<=t then return jsonb_build_object('owned',false); end if;
 if p_action='heartbeat' then
  st:=coalesce(p_payload->>'connection','connecting');
  if st not in ('idle','starting','connecting','pairing','open','disconnected','conflict_backoff','logged_out','error','resetting','reset_failed','lease_waiting','lease_lost') then st:='error'; end if;
  update public.whatsapp_session_leases set expires_at=t+interval '75 seconds',last_heartbeat_at=t,connection_state=st,
   state_changed_at=case when l.connection_state<>st then t else l.state_changed_at end,
   last_connected_at=case when st='open' and l.connection_state<>'open' then t else l.last_connected_at end,
   last_disconnect_at=case when st in ('disconnected','conflict_backoff','logged_out','error','lease_lost') and l.connection_state<>st then t else l.last_disconnect_at end where session_id=p_session;
  if l.connection_state<>st then insert into public.whatsapp_session_health_events(session_id,event) values(p_session,st); end if;
  return jsonb_build_object('owned',true);
 elsif p_action='release' then
  update public.whatsapp_session_leases set expires_at=t,connection_state='disconnected',state_changed_at=t,last_disconnect_at=t where session_id=p_session;
  insert into public.whatsapp_session_health_events(session_id,event) values(p_session,'lease_released');
  return jsonb_build_object('owned',true);
 elsif p_action='authGet' then
  select value into result from public.whatsapp_bot_auth where session_id=p_session and key_id=p_payload->>'keyId';
  return jsonb_build_object('owned',true,'value',result);
 elsif p_action in ('authSet','authSetMany') then
  if p_action='authSet' then
   if not (p_payload ? 'value') then raise exception 'Auth value required'; end if;
   p_payload:=jsonb_build_object('items',jsonb_build_array(p_payload));
  end if;
  if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items')>2500 then raise exception 'Invalid auth items'; end if;
  for item in select value from jsonb_array_elements(p_payload->'items') loop
   k:=item->>'keyId'; if k is null or length(k)=0 or length(k)>500 or not(item?'value') then raise exception 'Invalid auth item'; end if;
   insert into public.whatsapp_bot_auth(session_id,key_id,value,updated_at) values(p_session,k,item->'value',t) on conflict(session_id,key_id) do update set value=excluded.value,updated_at=excluded.updated_at;
  end loop;
  return jsonb_build_object('owned',true);
 elsif p_action='authDelete' then
  delete from public.whatsapp_bot_auth where session_id=p_session and key_id=p_payload->>'keyId';
  return jsonb_build_object('owned',true);
 elsif p_action='authReset' then
  delete from public.whatsapp_bot_auth where session_id=p_session;
  return jsonb_build_object('owned',true);
 end if;
 raise exception 'Unsupported session operation';
end; $$;
revoke all on function public.landview_whatsapp_session_control(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_session_control(text,text,uuid,jsonb) to service_role;
commit;