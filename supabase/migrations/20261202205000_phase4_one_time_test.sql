begin;
create table if not exists public.whatsapp_phase4_test_approval (
 id uuid primary key check(id='c74fa24e-46ae-433b-8a1f-697b3c31f79c'::uuid),
 conversation_id uuid not null references public.whatsapp_client_conversations(id),
 recipient_jid text not null check(recipient_jid ~ '^8801[0-9]{9}@s[.]whatsapp[.]net$'),
 message text not null check(message='LAND VIEW WhatsApp — Phase 4 test message. This is a one-time delivery and inbox acknowledgement test. No action is required.'),
 expires_at timestamptz not null, claimed_at timestamptz,
 outbox_id uuid unique references public.whatsapp_client_outbox(id)
);
alter table public.whatsapp_phase4_test_approval enable row level security;
revoke all on public.whatsapp_phase4_test_approval from public,anon,authenticated;
create or replace function public.landview_claim_phase4_test() returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.whatsapp_phase4_test_approval%rowtype; c public.whatsapp_client_conversations%rowtype; o public.whatsapp_client_outbox%rowtype; t timestamptz:=clock_timestamp(); normalized text;
begin
 if not coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return null; end if;
 select * into a from public.whatsapp_phase4_test_approval where id='c74fa24e-46ae-433b-8a1f-697b3c31f79c'::uuid for update;
 if not found or a.claimed_at is not null or a.outbox_id is not null or a.expires_at<=t or a.expires_at>t+interval '10 minutes' then return null;end if;
 select * into c from public.whatsapp_client_conversations where id=a.conversation_id;
 if not found or c.verified_at is null or c.status<>'open' then return null;end if;
 normalized:=regexp_replace(coalesce(c.phone_number,''),'[^0-9]','','g');
 if normalized ~ '^01[0-9]{9}$' then normalized:='88'||normalized;end if;
 if a.recipient_jid<>normalized||'@s.whatsapp.net' then return null;end if;
 -- No normal pending queue claim is allowed; this one-use approval creates only its own in-flight row.
 insert into public.whatsapp_client_outbox(conversation_id,to_jid,message,status,source,attempt_count,dedupe_key,created_at,updated_at)
 values(a.conversation_id,a.recipient_jid,a.message,'sending','phase4-test',1,'maintenance-test:'||a.id::text,t,t)
 returning * into o;
 update public.whatsapp_phase4_test_approval set claimed_at=t,outbox_id=o.id where id=a.id;
 return jsonb_build_object('id',o.id,'source',o.source,'attempt_count',o.attempt_count,'to_jid',o.to_jid,'message',o.message,'approvalId',a.id,'expiresAt',a.expires_at);
end; $$;
revoke all on function public.landview_claim_phase4_test() from public,anon,authenticated;
grant execute on function public.landview_claim_phase4_test() to service_role;
commit;