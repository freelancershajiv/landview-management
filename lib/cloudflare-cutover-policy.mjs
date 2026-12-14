// Strict management cutover routing, inactive unless explicitly enabled.
export const CF_ROUTES=new Set(["/cloudflare-auth-preview","/cloudflare-auth-preview/billing","/api/cloudflare-auth-preview","/api/cloudflare-auth-preview/document","/api/cloudflare-auth-preview/official-document","/api/cloudflare-auth-preview/report-print","/api/internal/cloudflare-migration-probe","/api/billing-verification/qr"]);
const staticFile=/^\/(?:favicon\.(?:ico|svg)|manifest\.json|robots\.txt|land-view-logo\.(?:svg|png)|icon-(?:192|512)\.png|_next\/(?:static|image)\/.*)$/;
export function managementCutoverRoute(path,method){
 if(CF_ROUTES.has(path)||staticFile.test(path))return {action:"allow"};
 if(method==="GET"||method==="HEAD"){
  if(path==="/"||path==="/login")return {action:"redirect",destination:"/cloudflare-auth-preview"};
  if(path==="/admin"||path.startsWith("/admin/")){
   const tab=path.includes("service-payments")?"payment":path.includes("report")?"monthly":path.includes("receipt")?"receipts":path.includes("discount")||path.includes("writeoff")?"relief":path.includes("editor")?"bill":"invoices";
   return {action:"redirect",destination:"/cloudflare-auth-preview/billing?tab="+tab};
  }
 }
 // No legacy route or API may reach the original database in strict mode.
 // Client and employee routes remain blocked until equivalent permission
 // scoped Cloudflare views have been implemented and verified.
 return {action:"block"};
}
