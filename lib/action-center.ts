import {selectRows,updateRows} from "@/lib/supabase-data";

type Row = Record<string, any>;

export type OrganizationAlert = {
  id?: string;
  alert_key: string;
  category: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  entity_type?: string | null;
  entity_id?: string | null;
  project_id?: string | null;
  href?: string | null;
  condition_active?: boolean;
  status: "open" | "acknowledged" | "resolved" | "dismissed";
  assigned_to?: string | null;
  acknowledged_by?: string | null;
  acknowledged_at?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
  metadata?: Row;
  first_detected_at?: string;
  last_detected_at?: string;
};

export type ActionCenterData = {
  score: number;
  status: "healthy" | "warning" | "critical";
  counts: { critical: number; warning: number; info: number; acknowledged: number; total: number };
  alerts: OrganizationAlert[];
  metrics: Row;
  generatedAt: string;
};

export async function scanOrganizationHealth(): Promise<ActionCenterData> {
  const rows=await selectRows("organization_alerts",{order:"last_detected_at:desc",limit:5000}) as OrganizationAlert[];
  const alerts=rows.filter(r=>r.condition_active===true&&!["resolved","dismissed"].includes(r.status));
  const counts={
    critical:alerts.filter(r=>r.severity==="critical").length,
    warning:alerts.filter(r=>r.severity==="warning").length,
    info:alerts.filter(r=>r.severity==="info").length,
    acknowledged:alerts.filter(r=>r.status==="acknowledged").length,
    total:alerts.length
  };
  const score=Math.max(0,100-counts.critical*16-counts.warning*7-counts.info*2);
  return {score,status:counts.critical?"critical":counts.warning?"warning":"healthy",counts,alerts,
    metrics:{source:"saved-alerts"},generatedAt:rows[0]?.last_detected_at||""};
}

export async function mutateOrganizationAlert(input: {
  alertKey: string;
  operation: "acknowledge" | "resolve" | "dismiss" | "assign" | "reopen";
  actor: string;
  assignedTo?: string;
  note?: string;
}) {
  const {actor,operation,assignedTo,note,alertKey}=input;
  const when=new Date().toISOString();
  const changes=operation==="assign"?{assigned_to:assignedTo||null}:
    operation==="acknowledge"?{status:"acknowledged",acknowledged_by:actor,acknowledged_at:when}:
    operation==="reopen"?{status:"open",resolved_at:null,resolved_by:null,resolution_note:null}:
    {status:operation==="resolve"?"resolved":"dismissed",resolved_at:when,resolved_by:actor,resolution_note:note||null};
  const rows=await updateRows("organization_alerts",{alert_key:alertKey},changes);
  if(!rows[0])throw Error("Alert not found.");
  return rows[0] as OrganizationAlert;
}
