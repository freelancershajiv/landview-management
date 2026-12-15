import {notFound} from "next/navigation";
import WhatsAppDashboard from "@/components/whatsapp-dashboard";
const views=["accounts","delivery","inbox","groups","rules","templates","reports","logs","diagnostics","settings","routing"] as const;
export default async function Page({params}:{params:Promise<{section:string}>}){const {section}=await params;const view=views.find(v=>v===section);if(!view)notFound();return <WhatsAppDashboard key={view} view={view}/>;}
