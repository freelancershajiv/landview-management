-- Additive only; execute after preview approval.
create table public.compliance_credentials (
 id uuid primary key default gen_random_uuid(), title text not null, title_bn text not null default '', authority text not null, authority_bn text not null default '', category text not null,
 registration_number text not null default '', public_number boolean not null default false,
 issued_on date, expires_on date, verified boolean not null default false, public_display boolean not null default false, verification_url text not null default '',
 notes text not null default '', archived boolean not null default false, document_name text not null default '', document_data text not null default '',
 updated_by text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (expires_on is null or issued_on is null or expires_on >= issued_on), check(length(document_data)<=1400000)
);
create table public.compliance_history(id uuid primary key default gen_random_uuid(),credential_id uuid not null references public.compliance_credentials(id),changed_at timestamptz not null default now(),actor text not null,old_record jsonb);
alter table public.compliance_credentials enable row level security;
alter table public.compliance_history enable row level security;
revoke all on public.compliance_credentials,public.compliance_history from anon,authenticated,public;
grant select,insert,update on public.compliance_credentials to service_role;
grant select,insert on public.compliance_history to service_role;
create function public.capture_compliance_history() returns trigger language plpgsql security invoker set search_path='' as $$begin insert into public.compliance_history(credential_id,actor,old_record) values(new.id,new.updated_by,to_jsonb(old)-'document_data'-'notes');return new;end;$$;
revoke all on function public.capture_compliance_history() from public,anon,authenticated;
create trigger compliance_history_update after update on public.compliance_credentials for each row execute function public.capture_compliance_history();
create view public.compliance_public_credentials with(security_invoker=true) as select id,title,title_bn,authority,authority_bn,category,case when public_number then registration_number else '' end as registration_number,issued_on,expires_on,verification_url from public.compliance_credentials where verified and public_display and not archived and (expires_on is null or expires_on >= (now() at time zone 'Asia/Dhaka')::date) and (issued_on is null or issued_on <= (now() at time zone 'Asia/Dhaka')::date);
revoke all on public.compliance_public_credentials from public,anon,authenticated;
grant select on public.compliance_public_credentials to service_role;
