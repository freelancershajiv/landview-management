"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const root = "/admin/billing";
const sections = [
  { path: "", label: "Overview" },
  { path: "/invoice-center", label: "Invoice Center" },
  { path: "/project", label: "Project Billing" },
  { path: "/construction-agreements", label: "Construction Agreements" },
  { path: "/due-bills", label: "Outstanding Dues" },
  { path: "/reports", label: "Reports" },
];
const reportPaths = ["/reports","/reconciliation","/integrity","/billing-control","/control"];
export default function BillingNavigation() {
  const pathname = (usePathname() || root).replace(/^\/admin\/finance(?=\/|$)/, root);
  const path = pathname.slice(root.length);
  const active = sections.some(s=>s.path===path) ? path : path === "/due-bills" ? "/due-bills" : reportPaths.includes(path) ? "/reports" : "/project";
  return <div className="lv-billing5-nav">
    <style>{`
      .lv-billing5-nav{margin-bottom:18px}
      .lv-billing5-nav nav{display:flex;gap:5px;flex-wrap:wrap;border-bottom:1px solid var(--lv-border-default);padding:0 0 7px}
      .lv-billing5-nav nav a{padding:11px 15px;min-height:44px;display:flex;align-items:center;justify-content:center;border-radius:8px;text-decoration:none;color:var(--lv-text-primary);font-size:13px;font-weight:700}
      .lv-billing5-nav nav a[aria-current=page]{background:var(--lv-brand-primary);color:var(--lv-text-inverse)!important}
      .lv-billing5-nav details{margin-top:10px;color:var(--lv-text-secondary);font-size:13px}
      .lv-billing5-nav summary{cursor:pointer;padding:8px 0}
      .lv-billing5-nav .lv-billing5-tools{display:flex;flex-wrap:wrap;gap:14px;padding:8px 0}
      .lv-billing5-nav .lv-billing5-tools a{color:var(--lv-brand-text)}
      @media(max-width:600px){.lv-billing5-nav nav{display:grid;grid-template-columns:1fr 1fr}.lv-billing5-nav nav a{padding:8px;font-size:12px}}
    `}</style>
    <nav aria-label="Billing sections">{sections.map(s => <Link key={s.path} href={root+s.path} aria-current={active===s.path?"page":undefined} data-lv-button={active===s.path?"primary":"secondary"}>{s.label}</Link>)}</nav>
    {active === "/reports" && <details><summary>Reconciliation and controls</summary><div className="lv-billing5-tools">
      <Link href={root+"/reconciliation"}>Reconciliation</Link><Link href={root+"/integrity"}>Integrity review</Link><Link href={root+"/billing-control"}>Billing controls</Link><Link href="/admin/accounts">Accounts & ledger</Link>
    </div></details>}
  </div>;
}
