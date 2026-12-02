begin;
update public.whatsapp_phase5_media_test_approval set expires_at=least(expires_at,clock_timestamp()) where id='fcbef23a-dda2-40a8-b652-d8062a7aec87';
create or replace function public.landview_claim_phase5_media_test() returns jsonb language sql security definer set search_path='' as $$select null::jsonb$$;
revoke all on function public.landview_claim_phase5_media_test() from public,anon,authenticated,service_role;
commit;