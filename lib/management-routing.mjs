// The management UI uses the existing, permission-checked controllers.
// Explicitly exclude retired authentication, background jobs and messaging endpoints.
const read = new Set([
  "management-dashboard","admin-balance-overview","admin/action-center","admin/daily-brief",
  "admin/management-search","admin/workload","admin/workflow/overview","admin/site-visits",
  "admin/employee-location-check","admin/public-portfolio","admin/project-reference-images",
  "admin/website-leads","admin/website-curation","accounts/ledger","project-context",
  "billing/project-statement","billing/project-statement-print","billing/project-workspace",
  "billing/invoice-center","billing/integrity","billing/bills","billing/bills/metadata",
  "billing/due-bills","billing/project-receipts","billing/reports-v44","billing/reports-v44/print",
  "billing/receipt-print","billing/payment-bills","billing/payment-lifecycle","billing/book-compatible",
  "billing/reconciliation-41","billing/control","billing/writeoffs","billing/adjustments",
  "billing/allocation-corrections","billing/payment-routing","billing/full-revision-v42",
  "project-billing","project-billing-compatible","project-management/reconciliation-audit",
  "projects/locations","site-visit-assignments","site-visits","workflow","service-workflow",
  "certificates","certificates/audit","certificates/templates","document-register/stats","compliance",
  "municipality-file-pass"
]);
const edit = new Set([
  "landview","project-management","project-management-ledger","project-management-safe-edit",
  "projects/new","project-public-visibility","project-public-map","registers","document-register","lifecycle"
]);
export function managementRoute(path,method,appHost){
  if(!appHost)return "";
  const get=method==="GET"||method==="HEAD";
  if(get&&(path==="/login"||path==="/"))return "entry";
  if(get&&/^\/(?:admin|projectmanagement)(?:\/|$)/.test(path)&&!path.startsWith("/admin/cloudflare-invoice-preview"))return "page";
  if(!path.startsWith("/api/"))return "";
  const name=path.slice(5);
  if(get&&(name==="session-fast"||name==="session-refresh"))return "session";
  // The existing D1-backed location controller writes only via POST.
  if(method==="POST"&&(name==="projects/locations"||name==="projects/locations/resolve"))return "controller";
  if((get&&read.has(name))||(edit.has(name)&&(get||["POST","PUT","PATCH","DELETE"].includes(method))))return "controller";
  return "";
}
