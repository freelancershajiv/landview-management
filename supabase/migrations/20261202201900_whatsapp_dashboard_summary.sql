create or replace function public.landview_whatsapp_dashboard_summary()
returns jsonb language sql stable security definer set search_path='' as $$
 with bounds as (select (date_trunc('day',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as today),
 queue_rows as (
 select 'finance'::text as queue,status,sent_at from public.whatsapp_finance_outbox
 union all select 'client',status,sent_at from public.whatsapp_client_outbox
 union all select 'legacy_site',status,sent_at from public.whatsapp_site_visit_outbox
 union all select 'employee_site',case when whatsapp_sent_at is not null or whatsapp_message_id is not null then 'sent' when whatsapp_publish_status='queued' then 'pending' when whatsapp_publish_status is null or whatsapp_publish_status='' then 'unverified' else whatsapp_publish_status end,whatsapp_sent_at from public.site_visits
 ), qcounts as (
 select queue,count(*) filter(where status='pending') as pending,count(*) filter(where status='sending') as sending,
 count(*) filter(where status in ('failed','skipped')) as failed,count(*) filter(where status='review') as review,
 count(*) filter(where status='suppressed') as suppressed,count(*) filter(where status='unverified') as unverified,
 count(*) filter(where status='sent' and sent_at>=(select today from bounds)) as sent_today
 from queue_rows group by queue
 ), missing as (
 select count(*) filter(where p.whatsapp_updates_enabled is true and p.whatsapp_number_status='active') as active_missing,
 count(*) filter(where p.whatsapp_updates_enabled is true and p.whatsapp_number_status is distinct from 'active') as unverified_missing
 from public.site_visits v join public.projects p on p.id=v.project_id
 where v.created_at>=now()-interval '30 days' and not exists(select 1 from public.whatsapp_client_outbox o where o.dedupe_key='client-site-visit:'||v.visit_code)
 ), accounts as (
 select count(*) filter(where connection_state='open' and expires_at>now()) as connected,
 count(*) filter(where expires_at>now()) as active_owners from public.whatsapp_session_leases
 ), inbox as (select count(*) as conversations,coalesce(sum(unread_count),0) as unread,count(*) filter(where human_handoff is true) as handoff from public.whatsapp_client_conversations)
 select jsonb_build_object('paused',coalesce((select paused from public.whatsapp_delivery_control where id=true),true),
 'queues',coalesce((select jsonb_agg(to_jsonb(q) order by queue) from qcounts q),'[]'::jsonb),
 'missing',(select to_jsonb(m) from missing m),'accounts',(select to_jsonb(a) from accounts a),'inbox',(select to_jsonb(i) from inbox i),
 'generatedAt',now());
$$;
revoke all on function public.landview_whatsapp_dashboard_summary() from public,anon,authenticated;
grant execute on function public.landview_whatsapp_dashboard_summary() to service_role;