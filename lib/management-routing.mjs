// The management UI uses the existing, permission-checked controllers.
// Explicitly exclude retired authentication, background jobs and messaging endpoints.
const read = new Set([
  "admin/project-register","admin/office-registers","management-dashboard","admin-balance-overview","admin/daily-brief",
  "admin/management-search","admin/workload","admin/site-visits",
  "admin/employee-location-check","admin/public-portfolio","admin/project-reference-images",
  "admin/website-leads","admin/website-curation","admin/website-content","proposal-item-discounts","proposal-conversion","accounts/ledger","project-context",
  "billing/project-statement","billing/project-statement-print","billing/project-workspace","billing/construction-agreements",
  "billing/invoice-center","billing/integrity","billing/bills","billing/bills/metadata",
  "billing/due-bills","billing/project-receipts","billing/reports-v44","billing/reports-v44/print",
  "billing/receipt-print","billing/payment-bills","billing/payment-lifecycle","billing/book-compatible",
  "billing/reconciliation-41","billing/control","billing/writeoffs","billing/adjustments",
  "billing/allocation-corrections","billing/payment-routing","billing/full-revision-v42",
  "project-billing","project-billing-compatible","project-management/reconciliation-audit",
  "projects/locations","site-visit-assignments","site-visits","site-visits/media","site-visits/retry-whatsapp","employee-whatsapp","admin/site-visits/media-queue",
  "certificates","certificates/audit","certificates/templates","compliance",
]);
const edit = new Set([
  "landview","project-management","project-management-ledger","project-management-safe-edit",
  "projects/new","project-public-visibility","project-public-map","lifecycle"
]);
const managementWrites=new Map([
  // This POST only renders a document from current records; it never mutates billing.
  ["billing/construction-agreements",new Set(["POST"])],
  ["certificates",new Set(["POST","PATCH"])],
  ["certificates/templates",new Set(["PATCH"])],
  ["admin/office-registers",new Set(["POST"])],
  ["admin/project-register",new Set(["PATCH"])],
  ["site-visit-assignments",new Set(["POST"])],
  ["site-visits",new Set(["POST"])],
  ["admin/site-visits",new Set(["POST"])],
  ["site-visits/retry-whatsapp",new Set(["POST"])],
  ["admin/site-visits/retry-whatsapp",new Set(["POST"])],
  ["employee-whatsapp",new Set(["POST"])],
  ["projects/locations",new Set(["POST"])],
  ["projects/locations/resolve",new Set(["POST"])],
  ["admin/project-reference-images",new Set(["POST","DELETE"])],
  ["admin/public-portfolio",new Set(["POST","PATCH"])],
  ["admin/website-curation",new Set(["PATCH"])],
  ["admin/website-content",new Set(["PUT"])],
  ["proposal-conversion",new Set(["POST"])],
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

