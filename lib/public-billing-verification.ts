import "server-only";
import {masterInvoiceNumber} from "@/lib/bill-categories";
import { d1 } from "@/lib/d1-server";
import { loadReceivableAuthority, type BillReceivableState, type ReceivableCategoryKey, type PaymentReceivableState } from "@/lib/billing-receivable-authority";
import { masterRank } from "@/lib/service-master.mjs";

type Row = Record<string, any>;
export type PublicBillingCategoryName = "Engineering Bill" | "Supervision Bill" | "Other Services Bill";

export type PublicBillingItem = {
  billId: string;
  date: string;
  description: string;
  rate: number;
  quantity: number;
  amount: number;
  discount: number;
  net: number;
};

export type PublicBillingPayment = {
  paymentId: string;
  date: string;
  amount: number;
  method: string;
  reference: string;
  status: string;
};

export type PublicBillingCategory = {
  name: PublicBillingCategoryName;
  gross: number;
  discount: number;
  paid: number;
  due: number;
  items: PublicBillingItem[];
  payments: PublicBillingPayment[];
};

export type PublicBillingVerification = {
  fileId: string;
  invoiceId: string;
  invoiceDate: string;
  clientName: string;
  projectName: string;
  projectType: string;
  floors: string;
  address: string;
  phone: string;
  status: "DUE" | "UNPAID" | "PARTIALLY PAID" | "FULL PAID";
  categories: PublicBillingCategory[];
  totals: { gross: number; discount: number; paid: number; due: number };
  lastPayment: PublicBillingPayment | null;
  updatedAt: string;
  billUpdatedAt?: string;
  paymentDueDate?: string;
};


const text = (value: unknown) => String(value ?? "").trim();
const cents = (value: unknown) => {
  const n = Number(value);
  if (!Number.isFinite(n)) throw Error("Billing amounts require review.");
  return Math.round(n * 100);
};
const total = (values: number[]) => values.reduce((sum, value) => sum + cents(value), 0) / 100;
// A signed project QR can be shared; never publish a raw phone or street address.
export function maskContact(raw:unknown){
 const digits=String(raw??"").replace(/\D/g,"");
 return digits.length>=7?"••••••"+digits.slice(-4):"";
}
const num = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const names: Record<ReceivableCategoryKey, PublicBillingCategoryName> = {
  engineering: "Engineering Bill", supervision: "Supervision Bill", other: "Other Services Bill",
};
const categoryKeys = ["engineering", "supervision", "other"] as const;
const allowedTables = new Set(["bills","invoices","payments","payment_invoice_allocations","billing_adjustments","billing_writeoff_log"]);
const dateOrder = (a: string, b: string) => b.localeCompare(a);

function item(bill: BillReceivableState): PublicBillingItem {
  return {
    billId: bill.billCode, date: text(bill.row.bill_date),
    description: text(bill.row.description).replace(/^\[[^\]]+\]\s*/, "") || names[bill.category],
    rate: num(bill.row.unit_price), quantity: num(bill.row.quantity),
    amount: total([bill.gross, bill.debitAdjustment]), discount: bill.effectiveDiscount,
    net: bill.effectiveAmount,
  };
}
function payment(p: PaymentReceivableState, amount: number): PublicBillingPayment {
  return {paymentId:p.paymentCode,date:text(p.row.payment_date),amount,method:text(p.row.payment_method)||"Client Payment",reference:"",status:"Verified"};
}

/**
 * Signed QR pages validate their token before invoking these loaders. Never
 * impersonate a staff session or reopen the protected legacy billing actions.
 * The server-signed D1 read gateway only receives the exact project scope.
 * Preview keys deliberately cannot access private finance records.
 */
async function readProject(rawFileId: string) {
  const fileId = text(rawFileId).toUpperCase();
  if (!/^LV-\d+$/.test(fileId)) throw Error("Invalid File ID.");
  const projects = await d1("read", {read:{
    table:"projects",select:"id,project_code,client_name_snapshot,project_name,project_type,number_of_stories_text,floors,phone_number_snapshot",
    filters:{project_code:fileId},limit:2,
  }}) as Row[];
  const project = projects?.[0];
  if (!Array.isArray(projects) || projects.length !== 1 || !project?.id || project.project_code !== fileId) throw Error("Project unavailable.");
  const projectId = text(project.id);
  let allocations: Row[] = [];
  const authority = await loadReceivableAuthority({projectId}, async (table, options = {}) => {
    if (!allowedTables.has(table) || options.filters?.project_id !== projectId) throw Error("Invalid verification scope.");
    const rows = await d1("read",{read:{...options,select:table==="bills"?String(options.select)+",updated_at":options.select,table,filters:{project_id:projectId}}}) as Row[];
    if (!Array.isArray(rows) || rows.length >= 5000 || rows.some(r=>r.project_id!==projectId)) throw Error("Project records incomplete.");
    if (table === "payment_invoice_allocations") allocations = rows;
    return rows;
  });
  if (!authority.complete) throw Error("Project records incomplete.");
  const effective = new Map(authority.payments.filter(p=>p.effective).map(p=>[p.paymentId,p]));
  const invoices = new Map(authority.invoices.map(i=>[i.invoiceId,i]));
  const perPayment = new Map<string,number>();
  const perInvoice = new Map<string,Map<string,number>>();
  for (const a of allocations) {
    const p=effective.get(text(a.payment_id)),i=invoices.get(text(a.invoice_id));
    if (!p || !i) continue;
    const amount=cents(a.allocated_amount);
    if (amount<0) throw Error("Payment allocations require review.");
    if (!amount) continue;
    perPayment.set(p.paymentId,(perPayment.get(p.paymentId)||0)+amount);
    const linked=perInvoice.get(i.invoiceId)||new Map<string,number>();
    linked.set(p.paymentId,(linked.get(p.paymentId)||0)+amount);
    perInvoice.set(i.invoiceId,linked);
  }
  for (const p of effective.values()) {
    if ((perPayment.get(p.paymentId)||0)!==cents(p.allocated)) throw Error("Payment allocations require review.");
  }
  const identity={fileId,clientName:text(project.client_name_snapshot),projectName:text(project.project_name),
    projectType:text(project.project_type),floors:text(project.number_of_stories_text||project.floors),
    address:"",phone:maskContact(project.phone_number_snapshot),updatedAt:new Date().toISOString()};
  return {identity,projectId,authority,effective,perInvoice};
}

export async function loadPublicBillingVerification(rawFileId: string, masterCategory?:ReceivableCategoryKey): Promise<PublicBillingVerification> {
  const {identity,projectId,authority,effective,perInvoice}=await readProject(rawFileId);
  const balances=authority.projects.get(projectId);
  const categories=categoryKeys.filter(key=>!masterCategory||key===masterCategory).map((key):PublicBillingCategory=>{
    const bills=authority.bills.filter(b=>b.category===key);
    const items=bills.map(item).sort((a,b)=>masterRank(names[key],a.description)-masterRank(names[key],b.description)||a.date.localeCompare(b.date));
    const credited=new Map<string,number>();
    for (const inv of authority.invoices.filter(i=>i.category===key)) {
      for (const [id,amount] of perInvoice.get(inv.invoiceId)||[]) credited.set(id,(credited.get(id)||0)+amount);
    }
    for (const p of effective.values()) {
      if(p.category===key) credited.set(p.paymentId,(credited.get(p.paymentId)||0)+cents(p.unallocated));
    }
    const payments=[...credited].filter(([,amount])=>amount>0).map(([id,amount])=>payment(effective.get(id)!,amount/100)).sort((a,b)=>dateOrder(a.date,b.date));
    return {name:names[key],gross:total(items.map(x=>x.amount)),discount:total(items.map(x=>x.discount)),
      paid:total(payments.map(x=>x.amount)),due:balances?.[`${key}Due`]??0,items,payments};
  });
  const totals={gross:total(categories.map(x=>x.gross)),discount:total(categories.map(x=>x.discount)),
    paid:total(categories.map(x=>x.paid)),due:total(categories.map(x=>x.due))};
  const payments=masterCategory?categories.flatMap(c=>c.payments):[...effective.values()].map(p=>payment(p,p.amount)).sort((a,b)=>dateOrder(a.date,b.date));
  const latestInvoice=authority.invoices.filter(i=>!masterCategory||i.category===masterCategory).sort((a,b)=>dateOrder(text(a.row.issue_date),text(b.row.issue_date)))[0];
  const latestBillDate=authority.bills.filter(b=>!masterCategory||b.category===masterCategory).map(b=>text(b.row.bill_date)).sort(dateOrder)[0]||"";
  return {...identity,invoiceId:masterCategory?masterInvoiceNumber(identity.fileId,masterCategory):latestInvoice?.invoiceCode||identity.fileId,
    invoiceDate:text(latestInvoice?.row.issue_date)||latestBillDate||payments[0]?.date||"",
    status:totals.due>0.009?"DUE":"FULL PAID",categories,totals,lastPayment:payments[0]||null};
}

/** A bill-specific QR never reports other bills or general project advances as its payments. */
export async function loadPublicBillVerification(rawFileId: string, rawBillCode: string): Promise<PublicBillingVerification> {
  const billCode=text(rawBillCode).toUpperCase();
  if (!/^BILL-[A-Z0-9-]{5,100}$/.test(billCode)) throw Error("Invalid invoice reference.");
  const {identity,projectId,authority,effective,perInvoice}=await readProject(rawFileId);
  const state=authority.billByCode.get(billCode);
  const matches=authority.invoices.filter(i=>i.billCode===billCode&&i.projectId===projectId);
  const invoice=matches[0];
  if (!state||state.projectId!==projectId||matches.length!==1||state.invoiceIds.length!==1||state.invoiceIds[0]!==invoice?.invoiceId||!invoice?.invoiceCode) throw Error("This invoice is not available for verification.");
  if (state.settled&&state.allocated+0.01<state.effectiveAmount) throw Error("This invoice requires payment reconciliation.");
  const billUpdatedAt=text(state.row.updated_at);
  const line=item(state);
  const payments=[...(perInvoice.get(invoice.invoiceId)||[])].map(([id,amount])=>payment(effective.get(id)!,amount/100)).sort((a,b)=>dateOrder(a.date,b.date));
  const paid=total(payments.map(p=>p.amount)),due=state.dueBeforeRelief;
  if (Math.abs(paid-state.paidForReceivable)>0.009) throw Error("This invoice requires payment reconciliation.");
  const totals={gross:line.amount,discount:line.discount,paid,due};
  return {...identity,billUpdatedAt,paymentDueDate:text(invoice.row.due_date),invoiceId:invoice.invoiceCode,invoiceDate:text(invoice.row.issue_date)||line.date,
    status:due>0.009?paid>0.009?"PARTIALLY PAID":"UNPAID":"FULL PAID",
    categories:[{name:names[state.category],...totals,items:[line],payments}],totals,lastPayment:payments[0]||null};
}
