do $patch$ declare src text; begin
 select pg_get_functiondef('public.landview_whatsapp_dashboard_summary()'::regprocedure) into src;
 if position('''generatedAt'',now()' in src)=0 then raise exception 'Summary anchor missing';end if;
 src:=replace(src,'''generatedAt'',now()','''reconciliation'',public.landview_whatsapp_reconciliation(),''generatedAt'',now()');
 execute src;
end $patch$;