create or replace function public.landview_whatsapp_reconciliation()
returns jsonb language sql stable security definer set search_path='' as $$
 with group_records as (
 select v.visit_code,p.project_code,v.visit_date,
 case when v.whatsapp_publish_status='failed' then 'failed' when v.whatsapp_publish_status='skipped' then 'skipped' when v.whatsapp_publish_status='review' then 'review' else 'unverified' end as status,
 case when v.whatsapp_publish_status is null or v.whatsapp_publish_status='' then 'Historical record without delivery evidence' else coalesce(v.whatsapp_publish_reason,'No confirmed delivery evidence') end as reason
 from public.site_visits v left join public.projects p on p.id=v.project_id
 where coalesce(v.whatsapp_publish_status,'') in ('','failed','skipped','review') and v.whatsapp_sent_at is null and v.whatsapp_message_id is null
 ), client_missing as (
 select v.visit_code,p.project_code,v.visit_date,case when p.whatsapp_number_checked_at<=v.created_at then 'verification_before_visit' else 'verification_after_or_unknown' end as verification_timing
 from public.site_visits v join public.projects p on p.id=v.project_id
 where v.created_at>=now()-interval '30 days' and p.whatsapp_updates_enabled is true and p.whatsapp_number_status='active'
 and not exists(select 1 from public.whatsapp_client_outbox o where o.dedupe_key='client-site-visit:'||v.visit_code)
 ), projects_to_review as (
 select project_code from public.projects where whatsapp_updates_enabled is true and whatsapp_number_status='active' and
 (whatsapp_number_checked_at is null or public.landview_whatsapp_canonical_phone(phone_number_snapshot) is null or public.landview_whatsapp_canonical_phone(phone_number_snapshot) is distinct from public.landview_whatsapp_canonical_phone(whatsapp_checked_phone))
 )
 select jsonb_build_object('groupRecords',coalesce((select jsonb_agg(to_jsonb(g) order by visit_date desc) from (select * from group_records order by visit_date desc limit 100) g),'[]'::jsonb),
 'groupTotal',(select count(*) from group_records),'missingClients',coalesce((select jsonb_agg(to_jsonb(m) order by visit_date desc) from client_missing m),'[]'::jsonb),
 'projectsToReview',coalesce((select jsonb_agg(project_code order by project_code) from projects_to_review),'[]'::jsonb));
$$;
revoke all on function public.landview_whatsapp_reconciliation() from public,anon,authenticated;
grant execute on function public.landview_whatsapp_reconciliation() to service_role;