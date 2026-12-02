begin;
alter table public.whatsapp_client_outbox drop constraint whatsapp_client_outbox_status_check;
alter table public.whatsapp_client_outbox add constraint whatsapp_client_outbox_status_check check(status in ('pending','sending','sent','failed','suppressed','review'));
alter table public.whatsapp_client_conversations add column if not exists assigned_employee_id uuid references public.employees(id) on delete set null,
 add column if not exists auto_reply_enabled boolean not null default true,
 add column if not exists reply_language text not null default 'auto' check(reply_language in ('auto','en','bn'));
create or replace function public.landview_whatsapp_client_delivery_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (old.status='sent' or old.sent_at is not null or old.provider_message_id is not null) and new.status<>'sent' then return null; end if;
 if old.status='review' and new.status not in ('review','sent') then return null; end if;
 return new;
end; $$;
revoke all on function public.landview_whatsapp_client_delivery_guard() from public,anon,authenticated;
drop trigger if exists landview_whatsapp_client_delivery_guard on public.whatsapp_client_outbox;
create trigger landview_whatsapp_client_delivery_guard before update on public.whatsapp_client_outbox for each row execute function public.landview_whatsapp_client_delivery_guard();
create or replace function public.landview_whatsapp_client_delivery(p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.whatsapp_client_outbox%rowtype; c public.whatsapp_client_conversations%rowtype; mid text; n integer; target text; retry_at timestamptz; dt timestamptz:=clock_timestamp();
begin
 if p_action='recover' then
  update public.whatsapp_client_outbox set status='review',last_error='Interrupted sender: verify provider outcome before any resend.',updated_at=dt
  where status='sending' and updated_at<dt-interval '10 minutes';
  get diagnostics n=row_count;return jsonb_build_object('ok',true,'review',n);
 end if;
 select * into o from public.whatsapp_client_outbox where id=(p_input->>'id')::uuid for update;
 if not found then return jsonb_build_object('ok',false,'reason','Outbox row not found'); end if;
 if p_action='sent' and o.status='sent' and o.provider_message_id=p_input->>'messageId' then return jsonb_build_object('ok',true,'alreadyRecorded',true); end if;
 if o.status<>'sending' or o.attempt_count is distinct from (p_input->>'attemptCount')::integer then return jsonb_build_object('ok',false,'reason','Outbox claim changed'); end if;
 if p_action='sent' then
  mid:=nullif(trim(p_input->>'messageId'),'');
  if mid is null then return jsonb_build_object('ok',false,'reason','Provider acknowledgement ID missing'); end if;
  update public.whatsapp_client_outbox set status='sent',provider_message_id=mid,last_error=null,sent_at=dt,updated_at=dt where id=o.id;
  if o.conversation_id is not null then
   perform 1 from public.whatsapp_client_conversations where id=o.conversation_id for update;
   if not exists(select 1 from public.whatsapp_client_messages where conversation_id=o.conversation_id and direction='outbound' and wa_message_id=mid) then
    insert into public.whatsapp_client_messages(conversation_id,wa_message_id,direction,message_type,body,sender_jid,delivery_status,sent_at,metadata)
    values(o.conversation_id,mid,'outbound',case when jsonb_typeof(o.media_json)='array' and jsonb_array_length(o.media_json)>0 then 'image' else 'text' end,o.message,'LAND_VIEW','sent',dt,jsonb_build_object('source',o.source,'outbox_id',o.id));
   end if;
   update public.whatsapp_client_conversations set last_message_at=greatest(last_message_at,dt),last_outbound_at=greatest(last_outbound_at,dt),updated_at=dt where id=o.conversation_id;
  end if;
  return jsonb_build_object('ok',true,'status','sent');
 elsif p_action='preflight' then
  select * into c from public.whatsapp_client_conversations where id=o.conversation_id;
  if coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return jsonb_build_object('ok',false,'reason','Maintenance paused','retry',true);end if;
  if o.source='bot-auto' and (not coalesce((select enabled from public.whatsapp_client_automation_control where id=true),false) or not coalesce(c.auto_reply_enabled,false) or c.verified_at is null or c.human_handoff or c.status<>'open' or c.wa_jid is distinct from o.to_jid or o.created_at<dt-interval '5 minutes') then return jsonb_build_object('ok',false,'reason','Automatic reply expired or no longer permitted','retry',false);end if;
  if o.source='admin-inbox' and (not coalesce(c.human_handoff,false) or c.status<>'open' or c.wa_jid is distinct from o.to_jid) then return jsonb_build_object('ok',false,'reason','Manual reply context changed','retry',false);end if;
  return jsonb_build_object('ok',true);
 elsif p_action in ('retry','review','suppress') then
  target:=case when p_action='review' then 'review' when p_action='suppress' then 'suppressed' when o.attempt_count>=10 then 'failed' else 'pending' end;
  retry_at:=dt+make_interval(secs=>least(900,15*power(2,least(6,greatest(0,o.attempt_count-1))))::double precision);
  update public.whatsapp_client_outbox set status=target,last_error=left(coalesce(p_input->>'error','Delivery not completed'),1000),next_attempt_at=retry_at,updated_at=dt where id=o.id;
  return jsonb_build_object('ok',true,'status',target);
 end if;
 raise exception 'Unsupported delivery action';
end; $$;
revoke all on function public.landview_whatsapp_client_delivery(text,jsonb) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_client_delivery(text,jsonb) to service_role;
create or replace function public.landview_whatsapp_conversation_settings(p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.whatsapp_client_conversations%rowtype; e uuid; l text;
begin
 select * into c from public.whatsapp_client_conversations where id=(p_input->>'conversationId')::uuid for update;
 if not found then return jsonb_build_object('ok',false,'reason','Conversation not found'); end if;
 if p_action='update' then
  if p_input?'assignedEmployeeId' then
   e:=nullif(p_input->>'assignedEmployeeId','')::uuid;
   if e is not null and not exists(select 1 from public.employees where id=e and status='Active') then return jsonb_build_object('ok',false,'reason','Active employee required'); end if;
   c.assigned_employee_id:=e;
  end if;
  if p_input?'autoReplyEnabled' then
   if jsonb_typeof(p_input->'autoReplyEnabled') is distinct from 'boolean' then raise exception 'Invalid preference';end if;
   c.auto_reply_enabled:=(p_input->>'autoReplyEnabled')::boolean;
  end if;
  if p_input?'replyLanguage' then
   l:=p_input->>'replyLanguage';if l not in ('auto','en','bn') then raise exception 'Invalid language';end if;c.reply_language:=l;
  end if;
  update public.whatsapp_client_conversations set assigned_employee_id=c.assigned_employee_id,auto_reply_enabled=c.auto_reply_enabled,reply_language=c.reply_language,updated_at=now() where id=c.id;
 elsif p_action<>'get' then raise exception 'Unsupported settings action';end if;
 return jsonb_build_object('ok',true,'assignedEmployeeId',c.assigned_employee_id,'autoReplyEnabled',c.auto_reply_enabled,'replyLanguage',c.reply_language);
end; $$;
revoke all on function public.landview_whatsapp_conversation_settings(text,jsonb) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_conversation_settings(text,jsonb) to service_role;
-- Additional per-conversation guard on insertion, preserving maintenance and global policy.
create or replace function public.landview_whatsapp_inbox_queue_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.source in ('bot-auto','admin-inbox') and coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return null; end if;
 if new.source='bot-auto' and (not coalesce((select enabled from public.whatsapp_client_automation_control where id=true),false) or not exists(select 1 from public.whatsapp_client_conversations c where c.id=new.conversation_id and c.verified_at is not null and not c.human_handoff and c.auto_reply_enabled and c.status='open' and c.wa_jid=new.to_jid)) then return null; end if;
 return new;
end; $$;
commit;