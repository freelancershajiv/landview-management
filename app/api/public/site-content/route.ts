import {getWebsiteContent} from "@/lib/website-content-server";
export const dynamic="force-dynamic";
export async function GET(){
 return Response.json({success:true,data:await getWebsiteContent(),meta:{backend:"cloudflare-d1"}},{headers:{"Cache-Control":"public,s-maxage=60","X-Landview-Data":"cloudflare-d1"}});
}
