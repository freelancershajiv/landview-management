const APIs=new Set(["/api/d1","/api/d1/health","/api/d1/report","/api/d1/document","/api/d1/statement","/api/d1/due-bill","/api/public/projects","/api/public/site-content","/api/public/team","/api/public/enquiry","/api/public/featured-projects","/api/billing-verification/qr","/api/bangladesh-locations"]);
const privatePath=/^\/(?:admin|employee|client|account|projectmanagement|login|cloudflare-auth-preview|billing)(?:\/|$)/;
export function liveRoute(path,method,appHost){
 const read=method==="GET"||method==="HEAD";
 if(path.startsWith("/api/")){
  if(path==="/api/internal/site-visit-whatsapp-drain")return appHost&&method==="POST"?"pass":"block";
  if(path==="/api/public/visitor-analytics")return !appHost&&method==="POST"?"pass":"block";
  if(path==="/api/analytics/visit"||path==="/api/analytics/interaction")return "ignore";
  if(!APIs.has(path)&&!/^\/api\/public\/compliance-certificate\/[a-f\d-]{36}$/i.test(path))return "block";
  if(path==="/api/d1/due-bill")return appHost&&method==="POST"?"pass":"block";
  if(!read&&(method!=="POST"||!["/api/d1","/api/public/enquiry"].includes(path)))return "block";
  if(!appHost&&path.startsWith("/api/d1")&&path!=="/api/d1/health")return "block";
  return "pass";
 }
 if(privatePath.test(path)){
  if(!read)return "block";
  if(!appHost)return "management";
  if(path==="/billing")return "billing";
  if(/\/reports/.test(path))return "monthly";
  if(/payment|receipt/.test(path))return path.includes("receipt")?"receipts":"payment";
  if(/discount|writeoff/.test(path))return "relief";
  if(/editor|revision/.test(path))return "bill";
  if(/projects|website|public-portfolio/.test(path))return "directory";
  return "invoices";
 }
 if(path==="/"&&appHost)return "invoices";
 if(!read&&!path.startsWith("/_next/"))return "block";
 return "pass";
}
