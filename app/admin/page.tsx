import CollectionAlerts from "./office-registers/collection-alerts";
import { LVButtonLink } from "@/components/lv-controls";
import AdminCommandCenter from "@/components/admin-command-center-v3";
import { requirePortalSession } from "@/lib/server-auth";

function isAdmin(user: Record<string, unknown>) { return String(user.role || user.Role || "").trim().toLowerCase() === "admin"; }



export default async function DashboardPage() {
  const { user } = await requirePortalSession(["admin", "manager", "employee"]);
  const record = user as Record<string, unknown>;
  const admin = isAdmin(record);
  const management = admin || String(record.role || record.Role || "").trim().toLowerCase() === "manager";

  return <>
    {management && <div className="lv-ui-actions lv-admin-shortcuts">
      <LVButtonLink href="/admin/website" variant="soft" className="lv-ui-shortcut"><span aria-hidden="true">⌁</span>Website Content</LVButtonLink>
      {admin && <LVButtonLink href="/admin/system-control" variant="soft" className="lv-ui-shortcut"><span aria-hidden="true">⚙</span>System Control</LVButtonLink>}
    </div>}
    {management&&<CollectionAlerts/>}
    <AdminCommandCenter />
  </>;
}
