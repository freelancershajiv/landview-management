begin;
create table if not exists public.whatsapp_client_automation_control (
 id boolean primary key default true check(id), enabled boolean not null default true, changed_at timestamptz not null default now()
);
alter table public.whatsapp_client_automation_control enable row level security;
revoke all on public.whatsapp_client_automation_control from public,anon,authenticated;
insert into public.whatsapp_client_automation_control(id,enabled) values(true,true) on conflict(id) do nothing;
create or replace function public.landview_whatsapp_inbox_control(p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.whatsapp_client_conversations%rowtype; o public.whatsapp_client_outbox%rowtype; paused boolean; enabled boolean; cid uuid; key text; msg text; latest timestamptz; affected integer;
begin
 select coalesce((select x.paused from public.whatsapp_delivery_control x where id=true),true) into paused;
 select coalesce((select x.enabled from public.whatsapp_client_automation_control x where id=true),false) into enabled;
 if p_action='status' then return jsonb_build_object('paused',paused,'enabled',enabled,'effective',enabled and not paused); end if;
 if p_action='settings' then
  if jsonb_typeof(p_input->'enabled') is distinct from 'boolean' then raise exception 'Enabled flag required'; end if;
  enabled:=(p_input->>'enabled')::boolean;
  update public.whatsapp_client_automation_control set enabled=(p_input->>'enabled')::boolean,changed_at=now() where id=true;
  return jsonb_build_object('paused',paused,'enabled',enabled,'effective',enabled and not paused);
 end if;
 cid:=(p_input->>'conversationId')::uuid;
 select * into c from public.whatsapp_client_conversations where id=cid for update;
 if not found then return jsonb_build_object('ok',false,'reason','Conversation not found'); end if;
 if p_action='markRead' then
  latest:=(p_input->>'lastSeenInboundAt')::timestamptz;
  if latest is null or c.last_inbound_at>latest then return jsonb_build_object('ok',true,'markedRead',false,'unread',c.unread_count); end if;
  update public.whatsapp_client_conversations set unread_count=0,updated_at=now() where id=cid;
  return jsonb_build_object('ok',true,'markedRead',true,'unread',0);
 elsif p_action='manualReply' then
  if paused then return jsonb_build_object('ok',false,'reason','Sending is paused for maintenance'); end if;
  if not c.human_handoff then return jsonb_build_object('ok',false,'reason','Take over the conversation before replying'); end if;
  if c.wa_jid !~ '^[0-9]+(@s[.]whatsapp[.]net|@lid)$' then return jsonb_build_object('ok',false,'reason','Unsupported client destination'); end if;
  if coalesce(p_input->>'requestId','') !~ '^[0-9a-fA-F-]{36}$' then return jsonb_build_object('ok',false,'reason','Reply request ID required'); end if;
  msg:=trim(coalesce(p_input->>'message','')); if length(msg)=0 or length(msg)>4000 then return jsonb_build_object('ok',false,'reason','Invalid reply'); end if;
  key:='admin-inbox:'||cid::text||':'||(p_input->>'requestId');
  insert into public.whatsapp_client_outbox(conversation_id,to_jid,message,dedupe_key,source) values(cid,c.wa_jid,msg,key,'admin-inbox') on conflict(dedupe_key) do nothing;
  select * into o from public.whatsapp_client_outbox where dedupe_key=key;
  if o.id is null then return jsonb_build_object('ok',false,'reason','Reply was not queued'); end if;
  if o.message<>msg or o.conversation_id<>cid then return jsonb_build_object('ok',false,'reason','Request ID was already used for another message'); end if;
  return jsonb_build_object('ok',true,'id',o.id,'status',o.status);
 end if;
 raise exception 'Unsupported inbox action';
end; $$;
revoke all on function public.landview_whatsapp_inbox_control(text,jsonb) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_inbox_control(text,jsonb) to service_role;
create or replace function public.landview_whatsapp_inbox_queue_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.source in ('bot-auto','admin-inbox') and coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return null; end if;
 if new.source='bot-auto' and (not coalesce((select enabled from public.whatsapp_client_automation_control where id=true),false) or not exists(select 1 from public.whatsapp_client_conversations c where c.id=new.conversation_id and c.verified_at is not null and not c.human_handoff)) then return null; end if;
 return new;
end; $$;
revoke all on function public.landview_whatsapp_inbox_queue_guard() from public,anon,authenticated;
drop trigger if exists landview_whatsapp_inbox_queue_guard on public.whatsapp_client_outbox;
create trigger landview_whatsapp_inbox_queue_guard before insert on public.whatsapp_client_outbox for each row execute function public.landview_whatsapp_inbox_queue_guard();
commit;