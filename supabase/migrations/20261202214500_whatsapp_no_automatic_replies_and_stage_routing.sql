begin;
-- Operator policy: automatic client replies are not in use.
update public.whatsapp_client_automation_control set enabled=false,changed_at=now() where id=true;
alter table public.whatsapp_client_automation_control alter column enabled set default false;
-- Allow existing project-stage group updates only for the original registered
-- project and its current enabled group destination.
do $patch$ declare src text; anchor text:='if kind<>''dynamic_project_group'' then return false;end if;';begin
 select pg_get_functiondef('public.landview_whatsapp_group_destination_ok(text,text,jsonb)'::regprocedure) into src;
 if position(anchor in src)=0 then raise exception 'Dynamic group guard anchor missing';end if;
 src:=replace(src,anchor,anchor||chr(10)||' if k~''^project-stage:LV-[0-9]+:.+:group$'' then
  select nullif(trim(p.whatsapp_group_target),''''),p.whatsapp_group_updates_enabled into project_target,enabled from public.projects p where p.project_code=split_part(k,'':'',2) limit 1;
  return coalesce(enabled and project_target=o->>''group_invite_code'',false);
 end if;');
 execute src;
end $patch$;
commit;