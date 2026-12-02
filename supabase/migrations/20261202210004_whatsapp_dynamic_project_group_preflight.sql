begin;
create or replace function public.landview_whatsapp_group_destination_ok(kind text,configured_target text,o jsonb)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare ledger_id uuid; project_target text; enabled boolean; k text:=coalesce(o->>'dedupe_key',''); raw_id text; src text;
begin
 if kind='group' then return coalesce(nullif(trim(configured_target),'')=o->>'group_invite_code',false);end if;
 if kind<>'dynamic_project_group' then return false;end if;
 -- The original finance trigger encodes the ledger ID, not the project ID.
 -- Resolve the actual ledger entry and its current project destination.
 if k~'^project-finance:[a-z_]+:[0-9a-fA-F-]{36}$' then
  src:=split_part(k,':',2);raw_id:=split_part(k,':',3);
 elsif k~'^project-finance-cheque-cashed:[0-9a-fA-F-]{36}$' then raw_id:=split_part(k,':',2);
 else return false;end if;
 if raw_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false;end if;
 ledger_id:=raw_id::uuid;
 select coalesce(nullif(trim(p.whatsapp_group_target),''),nullif(trim(s.whatsapp_group_invite_code),'')),p.whatsapp_group_updates_enabled
 into project_target,enabled from public.project_management_ledger l join public.projects p on p.id=l.project_id
 left join public.project_management_summary s on s.project_id=p.id
 where l.id=ledger_id and (src is null or lower(trim(coalesce(l.source,'')))=src) limit 1;
 return coalesce(enabled and project_target=o->>'group_invite_code',false);
end; $$;
revoke all on function public.landview_whatsapp_group_destination_ok(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.landview_whatsapp_group_destination_ok(text,text,jsonb) to service_role;
do $patch$ declare src text; anchor text:='g.destination_kind is distinct from ''group'' or nullif(trim(g.target),'''') is null or g.target is distinct from o->>''group_invite_code''';begin
 select pg_get_functiondef('public.landview_whatsapp_group_delivery(text,text,jsonb)'::regprocedure) into src;
 if position(anchor in src)=0 then raise exception 'Group routing anchor missing';end if;
 src:=replace(src,anchor,'not public.landview_whatsapp_group_destination_ok(g.destination_kind,g.target,o)');
 execute src;
end $patch$;
commit;