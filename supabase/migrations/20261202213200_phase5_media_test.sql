begin;
create table public.whatsapp_phase5_media_test_approval (
 id uuid primary key check(id='fcbef23a-dda2-40a8-b652-d8062a7aec87'::uuid),
 conversation_id uuid not null references public.whatsapp_client_conversations(id),
 recipient_jid text not null check(recipient_jid ~ '^8801[0-9]{9}@s[.]whatsapp[.]net$'),
 expires_at timestamptz not null,claimed_at timestamptz,outbox_id uuid unique references public.whatsapp_client_outbox(id)
);
alter table public.whatsapp_phase5_media_test_approval enable row level security;
revoke all on public.whatsapp_phase5_media_test_approval from public,anon,authenticated;
create function public.landview_claim_phase5_media_test() returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.whatsapp_phase5_media_test_approval%rowtype; c public.whatsapp_client_conversations%rowtype; o public.whatsapp_client_outbox%rowtype; t timestamptz:=clock_timestamp(); caption text:='LAND VIEW — Phase 5 photo and caption test. This is a synthetic test image, not a site visit. No action is required.'; media jsonb:=jsonb_build_array(jsonb_build_object('mimeType','image/png','base64','iVBORw0KGgoAAAANSUhEUgAAAKAAAABkCAIAAACO1KzYAAABCElEQVR42u3cQQqDMBBAURWv4Sp4dI+Vs8R9oYIkGZr0vX2D5DMwZNH1Os6FeW2uQGAERmAERmAERmCBERiBERiBERiBBUZgBEZgBEZgBEbg+a2lFLdgghEYgREYgREYgQVGYARGYARGYAQWGIEZzF7z45RSq+/IOTv528kmGIEFRmD+bMl63gU+lo6axaHh0tHv5LDbMMEILDACM/uSFebVI9Gr/aXm+SlsUTLBCCwwAmPJ6iPsvanfRmaCERiBEdiS9XsavjeNuCiZYAQWGIEZj3+6M8EIjMAIjMAIjMACIzACIzACIzACC4zACIzACIzACIzAAiMwAiMwAiMwAguMwAiMwES4Ae0eMw3VdESKAAAAAElFTkSuQmCC','caption',caption));
begin
 if not coalesce((select paused from public.whatsapp_delivery_control where id=true),true) then return null;end if;
 select * into a from public.whatsapp_phase5_media_test_approval where id='fcbef23a-dda2-40a8-b652-d8062a7aec87'::uuid for update;
 if not found or a.claimed_at is not null or a.outbox_id is not null or a.expires_at<=t or a.expires_at>t+interval '5 minutes' then return null;end if;
 select * into c from public.whatsapp_client_conversations where id=a.conversation_id;
 if not found or c.verified_at is null or c.status<>'open' or a.recipient_jid is distinct from public.landview_whatsapp_canonical_phone(c.phone_number)||'@s.whatsapp.net' then return null;end if;
 insert into public.whatsapp_client_outbox(conversation_id,to_jid,message,media_json,status,source,attempt_count,dedupe_key,created_at,updated_at)
 values(a.conversation_id,a.recipient_jid,caption,media,'sending','phase5-media-test',1,'maintenance-media-test:'||a.id::text,t,t) returning * into o;
 if o.status<>'sending' then raise exception 'Test policy rejected';end if;
 update public.whatsapp_phase5_media_test_approval set claimed_at=t,outbox_id=o.id where id=a.id;
 return jsonb_build_object('id',o.id,'source',o.source,'attempt_count',o.attempt_count,'to_jid',o.to_jid,'message',o.message,'media_json',o.media_json,'approvalId',a.id,'expiresAt',a.expires_at);
end; $$;
revoke all on function public.landview_claim_phase5_media_test() from public,anon,authenticated;
grant execute on function public.landview_claim_phase5_media_test() to service_role;
commit;