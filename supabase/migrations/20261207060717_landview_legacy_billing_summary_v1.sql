create or replace function public.landview_legacy_billing_summary_v1()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
with bill_source as (
  select project_id,status,net_amount,amount,discount
  from public.bills
  order by bill_date desc,created_at desc,bill_code desc,project_id desc
  limit 5000
), effective_bills as (
  select project_id,
    case when net_amount is not null then
      case when net_amount::text in ('NaN','Infinity','-Infinity') then 0 else net_amount end
    else
      (case when amount is null or amount::text in ('NaN','Infinity','-Infinity') then 0 else amount end)
      -(case when discount is null or discount::text in ('NaN','Infinity','-Infinity') then 0 else discount end)
    end as net
  from bill_source
  where lower(regexp_replace(coalesce(status,''),'^[[:space:]]+|[[:space:]]+$','','g'))
    not in ('void','voided','cancelled','canceled','rejected')
), bill_groups as (
  select project_id,count(*) as bill_count,sum(net) as billed
  from effective_bills group by project_id
), payment_source as (
  select amount,transaction_type,affects_business_balance,approval_status,status
  from public.payments
  order by payment_date desc,created_at desc,payment_code desc
  limit 5000
), effective_payments as (
  select case when amount is null or amount::text in ('NaN','Infinity','-Infinity') then 0 else amount end as amount
  from payment_source
  where lower(regexp_replace(coalesce(transaction_type,''),'^[[:space:]]+|[[:space:]]+$','','g')) <> 'personal income'
    and affects_business_balance is distinct from false
    and regexp_replace(lower(regexp_replace(coalesce(nullif(approval_status,''),status,''),'^[[:space:]]+|[[:space:]]+$','','g')),'[_-]+',' ','g')
      in ('','approved','received','paid','verified','complete','completed','full paid','fully paid','posted')
)
select jsonb_build_object(
  'billCount',coalesce((select sum(bill_count) from bill_groups),0),
  'totalBill',coalesce((select sum(billed) from bill_groups),0),
  'paymentCount',(select count(*) from effective_payments),
  'totalPaid',coalesce((select sum(amount) from effective_payments),0),
  'projects',coalesce((select jsonb_agg(to_jsonb(g) order by project_id) from bill_groups g),'[]'::jsonb)
);
$function$;
revoke all on function public.landview_legacy_billing_summary_v1() from public, anon, authenticated;
grant execute on function public.landview_legacy_billing_summary_v1() to service_role;
comment on function public.landview_legacy_billing_summary_v1() is 'Read-only legacy dashboard summary. Preserves 5000-row ceiling and effective bill/payment policy. Not canonical receivable authority.';
