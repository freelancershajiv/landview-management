import { requirePortalCapability } from "@/lib/server-auth";
import "./whatsapp-center.css";
export default async function WhatsAppLayout({children}:{children:React.ReactNode}){await requirePortalCapability("whatsapp.manage");return <div className="lv-wa-workspace">{children}</div>;}
