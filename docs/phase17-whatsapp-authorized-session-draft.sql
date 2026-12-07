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
declare item jsonb; key_id text; outcome jsonb; items jsonb := '[]'::jsonb; dispatched integer := 0;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from public.whatsapp_bot_tokens
    where token_hash = p_token_hash and enabled is true
  ) then
    return jsonb_build_object('authorized', false);
  end if;
  if p_action is null or p_action not in ('acquire','heartbeat','release','authGet','authSet','authSetMany','authDelete','authReset','diagnostics','authGetMany','authDeleteMany') then
    raise exception 'Unsupported session operation';
  end if;
  if p_action <> 'diagnostics' and (p_session is null or p_session !~ '^[A-Za-z0-9_-]{1,160}$' or p_owner is null) then
    raise exception 'Invalid session ownership request';
  end if;
  -- Batch operations retain the existing lease fence on every delegated key.
  -- Any ownership loss after a deletion aborts the transaction (no partial deletes).
  if p_action in ('authGetMany','authDeleteMany') then
    if jsonb_typeof(p_payload->'keyIds') is distinct from 'array' then raise exception 'Invalid auth key batch'; end if;
    if jsonb_array_length(p_payload->'keyIds') not between 1 and 50 then raise exception 'Invalid auth key batch size'; end if;
    for item in select value from jsonb_array_elements(p_payload->'keyIds') loop
      key_id := item #>> '{}';
      if jsonb_typeof(item) is distinct from 'string' or key_id is null or length(key_id) not between 1 and 500 then
        raise exception 'Invalid auth key';
      end if;
      outcome := public.landview_whatsapp_session_control(
        case when p_action='authGetMany' then 'authGet' else 'authDelete' end,
        p_session,p_owner,jsonb_build_object('keyId',key_id));
      if (outcome->>'owned') is distinct from 'true' then
        if p_action='authDeleteMany' and dispatched>0 then raise exception 'Batch ownership lost'; end if;
        return jsonb_build_object('authorized',true,'data',jsonb_build_object('owned',false));
      end if;
      dispatched := dispatched+1;
      if p_action='authGetMany' then
        items := items || jsonb_build_array(jsonb_build_object('keyId',key_id,'value',outcome->'value'));
      end if;
    end loop;
    return jsonb_build_object('authorized',true,'data',jsonb_build_object('owned',true,'items',items));
  end if;
  return jsonb_build_object('authorized', true, 'data',
    public.landview_whatsapp_session_control(p_action,p_session,p_owner,coalesce(p_payload,'{}'::jsonb)));
end;
$$;
revoke all on function public.landview_whatsapp_authorized_session_v1(text,text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.landview_whatsapp_authorized_session_v1(text,text,text,uuid,jsonb) to service_role;
commit;
