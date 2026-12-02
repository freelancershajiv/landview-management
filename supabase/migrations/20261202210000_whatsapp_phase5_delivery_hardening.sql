begin;
alter table public.whatsapp_finance_outbox drop constraint whatsapp_finance_outbox_status_check;
alter table public.whatsapp_finance_outbox add constraint whatsapp_finance_outbox_status_check check(status in ('pending','sending','sent','failed','suppressed','review'));
alter table public.whatsapp_site_visit_outbox drop constraint whatsapp_site_visit_outbox_status_check;
alter table public.whatsapp_site_visit_outbox add constraint whatsapp_site_visit_outbox_status_check check(status in ('pending','sending','sent','failed','suppressed','review'));
alter table public.whatsapp_client_outbox add column if not exists notification_project_id uuid references public.projects(id) on delete set null;
alter table public.whatsapp_client_outbox add column if not exists retry_safe boolean not null default false;
alter table public.whatsapp_finance_outbox add column if not exists retry_safe boolean not null default false;
alter table public.whatsapp_site_visit_outbox add column if not exists retry_safe boolean not null default false;
create or replace function public.landview_whatsapp_group_delivery(p_queue text,p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tbl text; o jsonb; r public.whatsapp_notification_rules%rowtype; g public.whatsapp_recipient_groups%rowtype; employee_phone text; mid text; target text; n int; at_count int; dt timestamptz:=clock_timestamp();
begin
 tbl:=case p_queue when 'finance' then 'whatsapp_finance_outbox' when 'site' then 'whatsapp_site_visit_outbox' else null end;
 if tbl is null then raise exception 'Invalid group queue';end if;
 if p_action='recover' then
  execute format('update public.%I set status=''review'',retry_safe=false,last_error=''Interrupted group sender: verify provider outcome before resend.'',updated_at=$1 where status=''sending'' and updated_at<$1-interval ''10 minutes''',tbl) using dt;
  get diagnostics n=row_count;return jsonb_build_object('ok',true,'review',n);
 end if;
 execute format('select to_jsonb(o) from public.%I o where id=$1 for update',tbl) into o using (p_input->>'id')::uuid;
 if o is null then return jsonb_build_object('ok',false,'reason','Outbox not found');end if;
 if p_action='sent' and o->>'status'='sent' and o->>'provider_message_id'=p_input->>'messageId' then return jsonb_build_object('ok',true,'alreadyRecorded',true);end if;
 at_count:=(o->>'attempt_count')::int;
 if o->>'status'<>'sending' or at_count is distinct from (p_input->>'attemptCount')::int then return jsonb_build_object('ok',false,'reason','Claim changed');end if;
 if p_action='preflight' then
  if coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return jsonb_build_object('ok',false,'retry',true,'reason','Maintenance paused');end if;
  if p_queue='site' and (coalesce(o->>'dedupe_key','')~'^site-visit(-fallback)?:' or (coalesce(o->>'event_key','site.visit')='site.visit' and coalesce(o->>'dedupe_key','') not like 'project-stage:%')) then return jsonb_build_object('ok',false,'reason','Original employee sender required');end if;
  select * into r from public.whatsapp_notification_rules where event_key=o->>'event_key';
  if not found or not coalesce(r.enabled,false) then return jsonb_build_object('ok',false,'reason','Notification rule disabled or missing');end if;
  select * into g from public.whatsapp_recipient_groups where slug=r.recipient_group_slug;
  if not found or not coalesce(g.enabled,false) or g.destination_kind is distinct from 'group' or nullif(trim(g.target),'') is null or g.target is distinct from o->>'group_invite_code' or g.sender_employee_id is distinct from p_input->>'employeeId' then return jsonb_build_object('ok',false,'reason','Group destination or configured sender changed; review required');end if;
  select phone_number into employee_phone from public.employees where employee_code=g.sender_employee_id and status='Active';
  if nullif(trim(employee_phone),'') is null then return jsonb_build_object('ok',false,'reason','Active sender number missing');end if;
  return jsonb_build_object('ok',true,'expectedPhone',employee_phone);
 elsif p_action='sent' then
  mid:=nullif(trim(p_input->>'messageId'),'');
  if mid is null then return jsonb_build_object('ok',false,'reason','Missing provider acknowledgement');end if;
  execute format('update public.%I set status=''sent'',provider_message_id=$1,sent_at=$2,updated_at=$2,last_error=null,retry_safe=false where id=$3',tbl) using mid,dt,(o->>'id')::uuid;
  get diagnostics n=row_count;return jsonb_build_object('ok',n=1);
 elsif p_action in ('review','retry','suppress') then
  target:=case when p_action='review' then 'review' when p_action='suppress' then 'suppressed' when at_count>=10 then 'failed' else 'pending' end;
  execute format('update public.%I set status=$1,retry_safe=$2,last_error=$3,updated_at=$4,next_attempt_at=$5 where id=$6',tbl) using target,p_action='retry',left(coalesce(p_input->>'error','Delivery not completed'),1000),dt,dt+make_interval(secs=>least(900,15*power(2,least(6,greatest(0,at_count-1))))::double precision),(o->>'id')::uuid;
  get diagnostics n=row_count;return jsonb_build_object('ok',n=1,'status',target);
 end if;
 raise exception 'Unsupported group operation';
end; $$;
revoke all on function public.landview_whatsapp_group_delivery(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_group_delivery(text,text,jsonb) to service_role;
-- Preserve acknowledged and ambiguous outcomes, including old callers.
create or replace function public.landview_whatsapp_group_outbox_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (old.status='sent' or old.sent_at is not null or old.provider_message_id is not null) and new.status<>'sent' then return null;end if;
 if old.status='review' and new.status not in ('review','sent') then return null;end if;
 if old.status='sending' and new.status in ('pending','failed') and not new.retry_safe then return null;end if;
 if old.status='failed' and new.status='pending' and (not old.retry_safe or coalesce((select paused from public.whatsapp_delivery_control where id=true),true)) then return null;end if;
 if new.status='sending' then new.retry_safe:=false;end if;
 return new;
end; $$;
revoke all on function public.landview_whatsapp_group_outbox_guard() from public,anon,authenticated;
create trigger landview_whatsapp_group_outbox_guard before update on public.whatsapp_finance_outbox for each row execute function public.landview_whatsapp_group_outbox_guard();
create trigger landview_whatsapp_group_outbox_guard before update on public.whatsapp_site_visit_outbox for each row execute function public.landview_whatsapp_group_outbox_guard();
create or replace function public.landview_whatsapp_ops_retry(p_queue text,p_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tbl text; n int;
begin
 if coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return jsonb_build_object('ok',false,'reason','Maintenance paused');end if;
 tbl:=case p_queue when 'finance' then 'whatsapp_finance_outbox' when 'site' then 'whatsapp_site_visit_outbox' when 'client' then 'whatsapp_client_outbox' else null end;
 if tbl is null then raise exception 'Invalid queue';end if;
 execute format('update public.%I set status=''pending'',attempt_count=0,next_attempt_at=clock_timestamp(),updated_at=clock_timestamp(),last_error=null,retry_safe=false where status=''failed'' and retry_safe and sent_at is null and provider_message_id is null and ($1 is null or id=$1)',tbl) using p_id;
 get diagnostics n=row_count;return jsonb_build_object('ok',p_id is null or n=1,'retried',n,'reason',case when p_id is not null and n=0 then 'Only confirmed pre-send failures are eligible; review other outcomes.' end);
end; $$;
revoke all on function public.landview_whatsapp_ops_retry(text,uuid) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_ops_retry(text,uuid) to service_role;
create or replace function public.landview_whatsapp_canonical_phone(v text) returns text language sql immutable set search_path='' as $$
 select case when d~'^01[0-9]{9}$' then '88'||d when d~'^1[0-9]{9}$' then '880'||d when d~'^00[1-9][0-9]{7,14}$' then substr(d,3) when d~'^[1-9][0-9]{7,14}$' then d else null end from (select regexp_replace(coalesce(v,''),'[^0-9]','','g') d) x
$$;
revoke all on function public.landview_whatsapp_canonical_phone(text) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_canonical_phone(text) to service_role;
create or replace function public.landview_whatsapp_project_preflight(o public.whatsapp_client_outbox) returns boolean language plpgsql stable security definer set search_path='' as $$
declare pid uuid; p public.projects%rowtype; phone text; checked text;
begin
 if o.source not in ('site-visit','project-stage','workflow','project-update') and o.notification_project_id is null then return true;end if;
 pid:=o.notification_project_id;
 if o.source='site-visit' then
  select project_id into pid from public.site_visits where visit_code=split_part(o.dedupe_key,':',2);
  if pid is null or (o.notification_project_id is not null and o.notification_project_id<>pid) then return false;end if;
 elsif pid is null then return false;end if;
 select * into p from public.projects where id=pid;
 if not found or not coalesce(p.whatsapp_updates_enabled,false) or p.whatsapp_number_status is distinct from 'active' or p.whatsapp_number_checked_at is null then return false;end if;
 phone:=public.landview_whatsapp_canonical_phone(p.phone_number_snapshot);
 checked:=public.landview_whatsapp_canonical_phone(p.whatsapp_checked_phone);
 return coalesce(phone is not null and phone=checked and o.to_jid=phone||'@s.whatsapp.net',false);
end; $$;
revoke all on function public.landview_whatsapp_project_preflight(public.whatsapp_client_outbox) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_project_preflight(public.whatsapp_client_outbox) to service_role;
do $patch$ declare src text; anchor text:='if o.source=''bot-auto'' and'; begin
 select pg_get_functiondef('public.landview_whatsapp_client_delivery(text,jsonb)'::regprocedure) into src;
 if position(anchor in src)=0 then raise exception 'Client preflight anchor missing';end if;
 src:=replace(src,anchor,'if not public.landview_whatsapp_project_preflight(o) then return jsonb_build_object(''ok'',false,''reason'',''Project recipient or verification changed; review required'',''retry'',false);end if;'||chr(10)||'  '||anchor);
 src:=replace(src,'set status=target,last_error=','set status=target,retry_safe=(p_action=''retry''),last_error=');
 execute src;
end $patch$;
-- Test record is preserved; the special claim function becomes permanently inert.
create or replace function public.landview_claim_phase4_test() returns jsonb language sql security definer set search_path='' as $$select null::jsonb$$;
revoke all on function public.landview_claim_phase4_test() from public,anon,authenticated,service_role;
revoke all on function public.landview_guard_site_visit_whatsapp_sent_status() from public,anon,authenticated;
commit;