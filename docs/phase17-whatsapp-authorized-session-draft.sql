-- Phase 17A candidate: deploy via a tracked migration before enabling the Edge flag.
-- No existing table, lease, credential, or function is modified.
begin;
create or replace function public.landview_whatsapp_authorized_session_v1(
  p_token_hash text, p_action text, p_session text, p_owner uuid, p_payload jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from public.whatsapp_bot_tokens
    where token_hash = p_token_hash and enabled is true
  ) then
    return jsonb_build_object('authorized', false);
  end if;
  if p_action is null or p_action not in ('acquire','heartbeat','release','authGet','authSet','authSetMany','authDelete','authReset','diagnostics') then
    raise exception 'Unsupported session operation';
  end if;
  if p_action <> 'diagnostics' and (p_session is null or p_session !~ '^[A-Za-z0-9_-]{1,160}$' or p_owner is null) then
    raise exception 'Invalid session ownership request';
  end if;
  return jsonb_build_object('authorized', true, 'data',
    public.landview_whatsapp_session_control(p_action,p_session,p_owner,coalesce(p_payload,'{}'::jsonb)));
end;
$$;
revoke all on function public.landview_whatsapp_authorized_session_v1(text,text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.landview_whatsapp_authorized_session_v1(text,text,text,uuid,jsonb) to service_role;
commit;
