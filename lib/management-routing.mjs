// The management UI uses the existing, permission-checked controllers.
// Explicitly exclude retired authentication, background jobs and messaging endpoints.
const read = new Set([
  "admin/project-register","management-dashboard","admin-balance-overview","admin/action-center","admin/daily-brief",
  "admin/management-search","admin/workload","admin/workflow/overview","admin/site-visits",
  "admin/employee-location-check","admin/public-portfolio","admin/project-reference-images",
  "admin/website-leads","admin/website-curation","admin/website-content","proposal-item-discounts","accounts/ledger","project-context",
  "billing/project-statement","billing/project-statement-print","billing/project-workspace",
  "billing/invoice-center","billing/integrity","billing/bills","billing/bills/metadata",
  "billing/due-bills","billing/project-receipts","billing/reports-v44","billing/reports-v44/print",
  "billing/receipt-print","billing/payment-bills","billing/payment-lifecycle","billing/book-compatible",
  "billing/reconciliation-41","billing/control","billing/writeoffs","billing/adjustments",
  "billing/allocation-corrections","billing/payment-routing","billing/full-revision-v42",
  "project-billing","project-billing-compatible","project-management/reconciliation-audit",
  "projects/locations","site-visit-assignments","site-visits","site-visits/media","admin/site-visits/media-queue","workflow","service-workflow",
  "certificates","certificates/audit","certificates/templates","document-register/stats","compliance",
  "municipality-file-pass"
]);
const edit = new Set([
  "landview","project-management","project-management-ledger","project-management-safe-edit",
  "projects/new","project-public-visibility","project-public-map","registers","document-register","lifecycle"
]);
const managementWrites=new Map([
  ["certificates",new Set(["POST","PATCH"])],
  ["certificates/templates",new Set(["PATCH"])],
  ["admin/project-register",new Set(["PATCH"])],
  ["site-visit-assignments",new Set(["POST"])],
  ["projects/locations",new Set(["POST"])],
  ["projects/locations/resolve",new Set(["POST"])],
  ["admin/project-reference-images",new Set(["POST","DELETE"])],
  ["admin/public-portfolio",new Set(["POST","PATCH"])],
  ["admin/website-curation",new Set(["PATCH"])],
  ["admin/website-content",new Set(["PUT"])],
  ["admin/website-leads",new Set(["PATCH"])],
  ["admin/website-leads/convert-project",new Set(["POST"])],
  ["admin/website-leads/convert-proposal",new Set(["POST"])]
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
  // Only enable the implemented non-financial methods on existing D1-backed controllers.
  const methods=managementWrites.get(name);
  if(methods?.has(method))return "controller";
  if((get&&read.has(name))||(edit.has(name)&&(get||["POST","PUT","PATCH","DELETE"].includes(method))))return "controller";
  return "";
}
