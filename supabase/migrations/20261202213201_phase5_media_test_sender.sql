do $patch$ declare src text; begin
 select pg_get_functiondef('public.landview_claim_phase5_media_test()'::regprocedure) into src;
 if position('''expiresAt'',a.expires_at' in src)=0 then raise exception 'Test claim anchor missing';end if;
 src:=replace(src,'''expiresAt'',a.expires_at','''expiresAt'',a.expires_at,''expectedPhone'',(select public.landview_whatsapp_canonical_phone(phone_number) from public.employees where employee_code=''EMP-0002'' and status=''Active'' limit 1)');
 execute src;
end $patch$;