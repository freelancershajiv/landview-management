alter table public.site_visits add column if not exists whatsapp_queue_requested_at timestamptz, add column if not exists whatsapp_next_attempt_at timestamptz, add column if not exists whatsapp_lease_token uuid, add column if not exists whatsapp_lease_expires_at timestamptz, add column if not exists whatsapp_client_queue_error text;
create index if not exists site_visits_whatsapp_queue_due_idx on public.site_visits(whatsapp_next_attempt_at) where whatsapp_publish_status='queued' and whatsapp_queue_requested_at is not null;
create index if not exists site_visits_whatsapp_queue_lease_idx on public.site_visits(whatsapp_lease_expires_at) where whatsapp_publish_status='sending';
create or replace function public.landview_pause_employee_whatsapp_claims() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.whatsapp_publish_status='sending' and coalesce(old.whatsapp_publish_status,'')<>'sending' and coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return null; end if;
 if (old.whatsapp_sent_at is not null or old.whatsapp_message_id is not null or old.whatsapp_publish_status='sent') and coalesce(new.whatsapp_publish_status,'')<>'sent' then return null; end if;
 return new;
end; $$;
revoke execute on function public.landview_pause_employee_whatsapp_claims() from public,anon,authenticated;
drop trigger if exists landview_pause_employee_whatsapp_claims on public.site_visits;
create trigger landview_pause_employee_whatsapp_claims before update of whatsapp_publish_status on public.site_visits for each row execute function public.landview_pause_employee_whatsapp_claims();
