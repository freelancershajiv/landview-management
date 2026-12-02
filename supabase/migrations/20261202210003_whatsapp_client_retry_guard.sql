create or replace function public.landview_whatsapp_client_delivery_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (old.status='sent' or old.sent_at is not null or old.provider_message_id is not null) and new.status<>'sent' then return null;end if;
 if old.status='review' and new.status not in ('review','sent') then return null;end if;
 if old.status='sending' and new.status in ('pending','failed') and not new.retry_safe then return null;end if;
 if old.status='failed' and new.status='pending' and (not old.retry_safe or coalesce((select paused from public.whatsapp_delivery_control where id=true),true)) then return null;end if;
 if new.status='sending' then new.retry_safe:=false;end if;
 return new;
end; $$;
revoke all on function public.landview_whatsapp_client_delivery_guard() from public,anon,authenticated;
