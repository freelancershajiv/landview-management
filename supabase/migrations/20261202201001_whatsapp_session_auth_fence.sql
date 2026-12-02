begin;
create or replace function public.landview_whatsapp_auth_fence() returns trigger language plpgsql security definer set search_path='' as $$
declare sid text; leased uuid;
begin
 sid:=case when tg_op='DELETE' then old.session_id else new.session_id end;
 if tg_op='UPDATE' and old.session_id<>new.session_id then raise exception 'Cannot move WhatsApp auth between sessions'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sid,0));
 select owner_id into leased from public.whatsapp_session_leases where session_id=sid and expires_at>clock_timestamp();
 if leased is not null and current_setting('landview.whatsapp_session_owner',true) is distinct from leased::text then raise exception 'WhatsApp auth session is protected by an active owner'; end if;
 if tg_op='DELETE' then return old; else return new; end if;
end; $$;
revoke all on function public.landview_whatsapp_auth_fence() from public,anon,authenticated;
drop trigger if exists landview_whatsapp_auth_fence on public.whatsapp_bot_auth;
create trigger landview_whatsapp_auth_fence before insert or update or delete on public.whatsapp_bot_auth for each row execute function public.landview_whatsapp_auth_fence();
do $patch$ declare src text; begin
 select pg_get_functiondef('public.landview_whatsapp_session_control(text,text,uuid,jsonb)'::regprocedure) into src;
 if position('landview.whatsapp_session_owner' in src)=0 then
  src:=replace(src,'if p_action=''heartbeat'' then','perform set_config(''landview.whatsapp_session_owner'',p_owner::text,true);'||chr(10)||' if p_action=''heartbeat'' then');
  execute src;
 end if;
end $patch$;
commit;