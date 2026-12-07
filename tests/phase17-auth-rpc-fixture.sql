-- Isolated CI database only. No production credentials or sessions.
create role anon;
create role authenticated;
create role service_role;
create table public.whatsapp_bot_tokens(token_hash text primary key,enabled boolean not null);
create table public.phase17_calls(action text,session_id text,owner_id uuid,payload jsonb);
grant select on public.whatsapp_bot_tokens to service_role;
grant select,insert on public.phase17_calls to service_role;
insert into public.whatsapp_bot_tokens values(repeat('a',64),true),(repeat('b',64),false);
-- Minimal delegate fixture: verifies dispatch, not the live session lease implementation.
create function public.landview_whatsapp_session_control(p_action text,p_session text,p_owner uuid,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  insert into public.phase17_calls values(p_action,p_session,p_owner,p_payload);
  return jsonb_build_object('owned',true);
end;
$$;
revoke all on function public.landview_whatsapp_session_control(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_session_control(text,text,uuid,jsonb) to service_role;
\ir ../docs/phase17-whatsapp-authorized-session-draft.sql
do $$
begin
  if has_function_privilege('anon','public.landview_whatsapp_authorized_session_v1(text,text,text,uuid,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.landview_whatsapp_authorized_session_v1(text,text,text,uuid,jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.landview_whatsapp_authorized_session_v1(text,text,text,uuid,jsonb)','EXECUTE') then
    raise exception 'Incorrect function permissions';
  end if;
end;
$$;
set role service_role;
do $$
declare owner uuid:='12345678-1234-1234-1234-123456789abc';
begin
  if public.landview_whatsapp_authorized_session_v1(repeat('b',64),'heartbeat','test-session',owner,'{}') is distinct from '{"authorized":false}'::jsonb
    or public.landview_whatsapp_authorized_session_v1(repeat('c',64),'heartbeat','test-session',owner,'{}') is distinct from '{"authorized":false}'::jsonb
    or public.landview_whatsapp_authorized_session_v1(null,'heartbeat','test-session',owner,'{}') is distinct from '{"authorized":false}'::jsonb then
    raise exception 'Invalid token accepted';
  end if;
  if exists(select 1 from public.phase17_calls) then raise exception 'Unauthorized dispatch'; end if;
  if public.landview_whatsapp_authorized_session_v1(repeat('a',64),'heartbeat','test-session',owner,'{"connection":"open"}') is distinct from '{"authorized":true,"data":{"owned":true}}'::jsonb then raise exception 'Valid dispatch failed'; end if;
  if (select count(*) from public.phase17_calls)<>1 then raise exception 'Unexpected dispatch count'; end if;
  begin
    perform public.landview_whatsapp_authorized_session_v1(repeat('a',64),'unknown','test-session',owner,'{}');
    raise exception 'Unexpected accepted action' using errcode='ZX001';
  exception when raise_exception then null; end;
end;
$$;
reset role;
update public.whatsapp_bot_tokens set enabled=false where token_hash=repeat('a',64);
set role service_role;
do $$
begin
  if public.landview_whatsapp_authorized_session_v1(repeat('a',64),'heartbeat','test-session','12345678-1234-1234-1234-123456789abc','{}') is distinct from '{"authorized":false}'::jsonb
    or (select count(*) from public.phase17_calls)<>1 then raise exception 'Revoked token dispatched'; end if;
end;
$$;
reset role;
