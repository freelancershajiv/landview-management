import {notFound} from "next/navigation";
import {cloudflareAuthPreviewEnabled} from "@/lib/cloudflare-auth-preview";
export const dynamic="force-dynamic";
export const metadata={title:"Cloudflare authentication preview",robots:{index:false,follow:false}};
export default function CloudflareAuthPreviewLayout({children}:{children:React.ReactNode}){
 if(!cloudflareAuthPreviewEnabled())notFound();
 return children;
}
