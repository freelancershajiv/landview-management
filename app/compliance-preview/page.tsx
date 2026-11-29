import {notFound} from "next/navigation";
import ComplianceWorkspace from "@/components/compliance-workspace";
export const dynamic="force-dynamic";
export const metadata={robots:{index:false,follow:false}};
export default function Page(){if(process.env.VERCEL_ENV!=="preview")notFound();return <ComplianceWorkspace demo/>;}
