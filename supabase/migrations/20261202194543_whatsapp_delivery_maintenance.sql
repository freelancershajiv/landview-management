-- Queue-level maintenance fence. No pending message is deleted or marked as sent.
create table if not exists public.whatsapp_delivery_control (id boolean primary key default true check(id), paused boolean not null default true, changed_at timestamptz not null default now());
alter table public.whatsapp_delivery_control enable row level security;
revoke all on public.whatsapp_delivery_control from public,anon,authenticated;
insert into public.whatsapp_delivery_control(id,paused) values(true,true) on conflict(id) do nothing;
create or replace function public.landview_pause_whatsapp_claims() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='sending' and coalesce(old.status,'')<>'sending' and coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return null; end if;
 return new;
end; $$;
revoke execute on function public.landview_pause_whatsapp_claims() from public,anon,authenticated;
drop trigger if exists landview_pause_whatsapp_claims on public.whatsapp_client_outbox;
create trigger landview_pause_whatsapp_claims before update on public.whatsapp_client_outbox for each row execute function public.landview_pause_whatsapp_claims();
drop trigger if exists landview_pause_whatsapp_claims on public.whatsapp_finance_outbox;
create trigger landview_pause_whatsapp_claims before update on public.whatsapp_finance_outbox for each row execute function public.landview_pause_whatsapp_claims();
drop trigger if exists landview_pause_whatsapp_claims on public.whatsapp_site_visit_outbox;
create trigger landview_pause_whatsapp_claims before update on public.whatsapp_site_visit_outbox for each row execute function public.landview_pause_whatsapp_claims();
