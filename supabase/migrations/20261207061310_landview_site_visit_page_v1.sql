-- Conditional, read-only site-visit snapshot for admin/manager page requests.
-- The gateway and application still enforce session and role restrictions.
create or replace function public.landview_site_visit_page_v1(p_limit integer,p_offset integer,p_revision text default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare payload jsonb; revision text;
begin
  if p_limit is null or p_limit<1 or p_limit>101 or p_offset is null or p_offset<0 or p_offset>1000000 then
    raise exception 'Invalid site visit pagination';
  end if;
  with page as materialized (
    select id,visit_code,project_id,employee_id,visited_by,visit_date,visit_purpose,purpose,observations,action_required,status,notes,
           visit_photo_drive_file_id,visit_photo_path,problem_photo_drive_file_id,problem_photo_path,location_verification_status,
           location_accuracy_m,location_distance_m,created_at,updated_at,whatsapp_sent_at,whatsapp_message_id,whatsapp_publish_status,
           whatsapp_publish_reason,whatsapp_client_queue_error,whatsapp_last_attempt_at,whatsapp_attempt_count
    from public.site_visits order by visit_date desc,created_at desc,id desc limit p_limit offset p_offset
  ), pr as (
    select id,project_code,project_name,client_name_snapshot,location,whatsapp_updates_enabled,whatsapp_checked_phone,phone_number_snapshot,whatsapp_number_status
    from public.projects where id in (select project_id from page)
  ), emp as (
    select id,employee_code,name from public.employees where id in (select employee_id from page)
  ), ob as (
    select dedupe_key,status,last_error,sent_at,provider_message_id,attempt_count from public.whatsapp_client_outbox
    where dedupe_key in (select 'client-site-visit:' || visit_code from page)
  )
  select jsonb_build_object(
    'visits',coalesce((select jsonb_agg(to_jsonb(v) order by visit_date desc,created_at desc,id desc) from page v),'[]'::jsonb),
    'projects',coalesce((select jsonb_agg(to_jsonb(x) order by id) from pr x),'[]'::jsonb),
    'employees',coalesce((select jsonb_agg(to_jsonb(x) order by id) from emp x),'[]'::jsonb),
    'outbox',coalesce((select jsonb_agg(to_jsonb(x) order by dedupe_key) from ob x),'[]'::jsonb)
  ) into payload;
  revision := md5(payload::text);
  if revision=p_revision then return jsonb_build_object('revision',revision,'unchanged',true); end if;
  return payload || jsonb_build_object('revision',revision,'unchanged',false);
end
$function$;
revoke all on function public.landview_site_visit_page_v1(integer,integer,text) from public, anon, authenticated;
grant execute on function public.landview_site_visit_page_v1(integer,integer,text) to service_role;
