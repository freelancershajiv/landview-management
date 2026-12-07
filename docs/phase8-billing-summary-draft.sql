-- Phase 8: read-only candidate for legacy dashboard summaries.
-- Not a migration. No financial writes or receivable recalculation.
-- Preserve the existing gateway's default ordering and 5,000-row ceiling
-- before applying the effective bill/payment filters.
with bill_source as (
  select project_id, status, net_amount, amount, discount
  from public.bills
  order by bill_date desc, created_at desc, bill_code desc, project_id desc
  limit 5000
), effective_bills as (
  select project_id, coalesce(net_amount, coalesce(amount,0)-coalesce(discount,0)) as net
  from bill_source
  where lower(btrim(coalesce(status,''))) not in ('void','voided','cancelled','canceled','rejected')
), bill_groups as (
  select project_id, count(*) as bill_count, sum(net) as billed
  from effective_bills group by project_id
), payment_source as (
  select amount, transaction_type, affects_business_balance, approval_status, status
  from public.payments
  order by payment_date desc, created_at desc, payment_code desc
  limit 5000
), effective_payments as (
  select amount from payment_source
  where lower(btrim(coalesce(transaction_type,''))) <> 'personal income'
    and affects_business_balance is distinct from false
    and regexp_replace(lower(btrim(coalesce(nullif(approval_status,''),status,''))), '[_-]+', ' ', 'g')
       in ('','approved','received','paid','verified','complete','completed','full paid','fully paid','posted')
)
select jsonb_build_object(
  'billCount', coalesce((select sum(bill_count) from bill_groups),0),
  'totalBill', coalesce((select sum(billed) from bill_groups),0),
  'paymentCount', (select count(*) from effective_payments),
  'totalPaid', coalesce((select sum(amount) from effective_payments),0),
  'projects', coalesce((select jsonb_agg(to_jsonb(g) order by project_id) from bill_groups g),'[]'::jsonb)
) as summary;
-- Before integration: verify parity with actual JS mapper (including unusual
-- whitespace and non-finite numeric edge cases), preserve canonical
-- loadReceivableAuthority() for billing dashboard due/write-offs, test all
-- affected roles, and generate a tracked migration with the Supabase CLI.
-- Use SECURITY INVOKER, explicit service_role-only EXECUTE and no browser
-- exposure. Keep the existing OIDC gateway and app permission checks.
