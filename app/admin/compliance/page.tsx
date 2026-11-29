import {requirePortalSession} from "@/lib/server-auth";
import ComplianceWorkspace from "@/components/compliance-workspace";
export const dynamic="force-dynamic";
export default async function Page(){await requirePortalSession(["admin"]);return <ComplianceWorkspace demo={process.env.VERCEL_ENV==="preview"}/>;}
