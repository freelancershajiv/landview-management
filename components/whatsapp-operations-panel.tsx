"use client";

import Link from "next/link";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

type Tab = "overview" | "log" | "failed" | "rules" | "templates" | "groups";
type MessageRow = {
  id: string;
  queue: "finance" | "site" | "client";
  module: string;
  eventKey: string;
  priority: "critical" | "important" | "routine";
  status: string;
  attempts: number;
  retrySafe?: boolean;
  message: string;
  dedupeKey?: string | null;
  recipientGroup?: string | null;
  destination?: string | null;
  clientName?: string | null;
  projectCode?: string | null;
  source?: string | null;
  templateKey?: string | null;
  error?: string | null;
  nextAttemptAt?: string | null;
  createdAt?: string | null;
  sentAt?: string | null;
};
type Rule = {
  event_key: string;
  label: string;
  module: string;
  enabled: boolean;
  priority: "critical" | "important" | "routine";
  recipient_group_slug?: string | null;
  template_key?: string | null;
};
type Template = {
  template_key: string;
  label: string;
  module: string;
  description?: string | null;
  body: string;
  enabled: boolean;
};
type RecipientGroup = {
  slug: string;
  name: string;
  destination_kind: string;
  target?: string | null;
  sender_employee_id?: string | null;
  enabled: boolean;
};
type OpsState = {
  stats: { retrySafe?:number; pending: number; sending: number; queued: number; failed: number; suppressed: number; sentToday: number; retrying: number };
  messages: MessageRow[];
  rules: Rule[];
  templates: Template[];
  groups: RecipientGroup[];
  generatedAt?: string;
};

const card: CSSProperties = { border: "1px solid var(--lv-border-default)", borderRadius: 16, background: "var(--lv-surface-panel)", boxShadow: "0 8px 30px rgba(15,23,42,.05)" };
const button: CSSProperties = { border: "1px solid #cbd5e1", background: "var(--lv-surface-panel)", color: "var(--lv-text-primary)", borderRadius: 9, padding: "8px 11px", cursor: "pointer", fontWeight: 800, fontSize: 12 };
const redButton: CSSProperties = { ...button, border: "1px solid #dc2626", background: "#dc2626", color: "#fff" };

function when(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleString();
}

function StatusBadge({ value }: { value: string }) {
  const key = String(value || "pending").toLowerCase();
  const map: Record<string, { bg: string; color: string; label: string }> = {
    sent: { bg: "#dcfce7", color: "var(--lv-success)", label: "Sent" },
    pending: { bg: "#fef3c7", color: "var(--lv-warning)", label: "Queued" },
    sending: { bg: "#dbeafe", color: "var(--lv-info)", label: "Sending" },
    failed: { bg: "#fee2e2", color: "var(--lv-danger)", label: "Failed" },
    review: { bg: "#fef3c7", color: "var(--lv-warning)", label: "Review required" },
    suppressed: { bg: "#f1f5f9", color: "var(--lv-text-secondary)", label: "Suppressed" },
  };
  const state = map[key] || { bg: "#f1f5f9", color: "var(--lv-text-secondary)", label: value || "Unknown" };
  return <span className={`lv-wa-badge is-${key}`} style={{ display: "inline-flex", padding: "5px 8px", borderRadius: 999, background: state.bg, color: state.color, fontSize: 11, fontWeight: 900 }}>{state.label}</span>;
}

function PriorityBadge({ value }: { value: string }) {
  const key = String(value || "routine").toLowerCase();
  const state = key === "critical"
    ? { bg: "#fee2e2", color: "var(--lv-danger)" }
    : key === "important"
      ? { bg: "#ffedd5", color: "var(--lv-warning)" }
      : { bg: "#f1f5f9", color: "var(--lv-text-secondary)" };
  return <span className={`lv-wa-badge lv-wa-priority is-${key}`} style={{ display: "inline-flex", padding: "4px 7px", borderRadius: 999, background: state.bg, color: state.color, fontSize: 10, fontWeight: 900, textTransform: "uppercase" }}>{key}</span>;
}

function StatCard({ label, value, detail, danger }: { label: string; value: number | string; detail: string; danger?: boolean }) {
  return (
    <div className={`lv-wa-card lv-wa-stat ${danger ? "is-danger" : ""}`} style={{ ...card, padding: 18, borderColor: danger ? "#fecaca" : "#e2e8f0" }}>
      <div style={{ color: "var(--lv-text-muted)", fontSize: 12, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".06em" }}>{label}</div>
      <div style={{ marginTop: 7, color: danger ? "#b91c1c" : "#0f172a", fontSize: 28, fontWeight: 900 }}>{value}</div>
      <div style={{ marginTop: 5, color: "var(--lv-text-muted)", fontSize: 12 }}>{detail}</div>
    </div>
  );
}

export default function WhatsAppOperationsPanel({view,paused}:{view:"delivery"|"routing"|"logs";paused:boolean}) {
  const [tab,setTab]=useState<Tab>(view==="routing"?"rules":view==="logs"?"log":"failed");
  const loadInFlight=useRef(false);
  const [queueFilter,setQueueFilter]=useState("all");
  const [search,setSearch]=useState("");
  const [statusFilter,setStatusFilter]=useState("all");
  const [ops, setOps] = useState<OpsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, string>>({});
  const [groupDrafts, setGroupDrafts] = useState<Record<string, string>>({});

  async function loadOps(silent = false) {
    if(loadInFlight.current)return;
    loadInFlight.current=true;
    if (!silent) setLoading(true);
    try {
      const response = await fetch("/api/admin/whatsapp?mode=ops", { cache: "no-store" });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(json?.error || "Could not load WhatsApp operations.");
      const data = json.data as OpsState;
      setOps(data);
      setError("");
      setTemplateDrafts((prev) => {
        const next = { ...prev };
        for (const row of data.templates || []) if (next[row.template_key] === undefined) next[row.template_key] = row.body || "{{message}}";
        return next;
      });
      setGroupDrafts((prev) => {
        const next = { ...prev };
        for (const row of data.groups || []) if (next[row.slug] === undefined) next[row.slug] = row.target || "";
        return next;
      });
    } catch (err: any) {
      setError(String(err?.message || "Could not load WhatsApp operations."));
    } finally {
      loadInFlight.current=false;
      if (!silent) setLoading(false);
    }
  }

  async function post(action: string, payload: Record<string, unknown> = {}, workKey = action) {
    if(paused&&["retry","retry_all_failed"].includes(action))return null;
    if(["retry","retry_all_failed"].includes(action)&&!window.confirm("Requeue failed delivery? Review recipient and previous delivery outcome first."))return null;
    setWorking(workKey);
    try {
      const response = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(json?.error || "WhatsApp action failed.");
      await loadOps(true);
      setError("");
      return json.data;
    } catch (err: any) {
      setError(String(err?.message || "WhatsApp action failed."));
      return null;
    } finally {
      setWorking("");
    }
  }

  useEffect(() => {
    loadOps();
    const timer = window.setInterval(() => {if(document.visibilityState==="visible")void loadOps(true);},15000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered=useMemo(()=>(ops?.messages||[]).filter(row=>(queueFilter==="all"||row.queue===queueFilter)&&(statusFilter==="all"||row.status===statusFilter)&&[row.message,row.module,row.eventKey,row.projectCode,row.clientName,row.error].join(" ").toLowerCase().includes(search.trim().toLowerCase())),[ops,queueFilter,statusFilter,search]);
  const failed = useMemo(() => filtered.filter((row) => row.status === "failed"), [filtered]);
  const recent = useMemo(() => (ops?.messages || []).slice(0, 10), [ops]);

  const tabs: Array<{ key: Tab; label: string; count?: number }> = [
    { key: "overview", label: "Overview" },
    { key: "log", label: "Message Log" },
    { key: "failed", label: "Failed", count: ops?.stats.failed || 0 },
    { key: "rules", label: "Notification Rules" },
    { key: "templates", label: "Templates" },
    { key: "groups", label: "Recipient Groups" },
  ].filter(item=>view==="routing"?["rules","templates","groups"].includes(item.key):view==="logs"?item.key==="log":["failed","log"].includes(item.key)) as Array<{key:Tab;label:string;count?:number}>;

  function messageTable(rows: MessageRow[]) {
    return (
      <div className="lv-wa-table-scroll" role="region" aria-label="WhatsApp delivery messages" tabIndex={0} style={{ overflowX: "auto" }}>
        <table className="lv-wa-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: 1000 }}>
          <thead>
            <tr style={{ background: "var(--lv-surface-muted)", color: "var(--lv-text-muted)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".05em" }}>
              <th style={{ textAlign: "left", padding: "11px 12px" }}>Time</th>
              <th style={{ textAlign: "left", padding: "11px 12px" }}>Module / Event</th>
              <th style={{ textAlign: "left", padding: "11px 12px" }}>Message</th>
              <th style={{ textAlign: "left", padding: "11px 12px" }}>Priority</th>
              <th style={{ textAlign: "left", padding: "11px 12px" }}>Status</th>
              <th style={{ textAlign: "left", padding: "11px 12px" }}>Attempts</th>
              <th style={{ textAlign: "right", padding: "11px 12px" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {!rows.length ? (
              <tr><td colSpan={7} style={{ padding: 26, textAlign: "center", color: "var(--lv-text-muted)" }}>No messages in this view.</td></tr>
            ) : rows.map((row) => {
              const rule = ops?.rules.find((item) => item.event_key === row.eventKey);
              const group = ops?.groups.find((item) => item.slug === rule?.recipient_group_slug);
              return (
              <tr key={`${row.queue}:${row.id}`} style={{ borderTop: "1px solid var(--lv-border-default)", verticalAlign: "top" }}>
                <td style={{ padding: 12, color: "var(--lv-text-muted)", fontSize: 12, whiteSpace: "nowrap" }}>{when(row.sentAt || row.createdAt)}</td>
                <td style={{ padding: 12 }}>
                  <div style={{ fontWeight: 900, color: "var(--lv-text-strong)", fontSize: 13 }}>{row.module}</div>
                  <div style={{ marginTop: 4, color: "var(--lv-text-muted)", fontSize: 11 }}>{row.eventKey}</div>
                  {row.projectCode && /^LV-\d+$/.test(row.projectCode) && <Link href={`/admin/projects/${encodeURIComponent(row.projectCode)}/lifecycle`}>{row.projectCode}</Link>}
                  {group && <div style={{ marginTop: 4, fontSize: 11, color: "var(--lv-text-muted)" }}>
                    Configured route · {group.name}{group.sender_employee_id ? ` · Sender ${group.sender_employee_id}` : ""}
                  </div>}
                </td>
                <td style={{ padding: 12, maxWidth: 430 }}>
                  <div style={{ color: "var(--lv-text-primary)", fontSize: 12, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 78, overflow: "hidden" }}>{row.message || "—"}</div>
                  {row.error ? <div style={{ marginTop: 6, color: "var(--lv-danger)", fontSize: 11, lineHeight: 1.4 }}>{row.error}</div> : null}
                </td>
                <td style={{ padding: 12 }}><PriorityBadge value={row.priority} /></td>
                <td style={{ padding: 12 }}><StatusBadge value={row.status} /></td>
                <td style={{ padding: 12, fontSize: 12, color: "var(--lv-text-secondary)" }}>{row.attempts}</td>
                <td style={{ padding: 12, textAlign: "right" }}>
                  {row.status === "failed" && row.retrySafe ? (
                    <button className="lv-wa-btn" data-lv-button="secondary" type="button" style={button} disabled={paused || working === `retry:${row.queue}:${row.id}`} onClick={() => post("retry", { queue: row.queue, id: row.id }, `retry:${row.queue}:${row.id}`)}>
                      {paused?"Paused":working === `retry:${row.queue}:${row.id}` ? "Retrying…" : "Retry"}
                    </button>
                  ) : row.status === "pending" && row.attempts > 0 ? <span style={{ color: "var(--lv-warning)", fontSize: 11, fontWeight: 800 }}>AUTO RETRY</span> : <span style={{ color: "var(--lv-text-muted)", fontSize: 11 }}>—</span>}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="lv-wa-page lv-wa-operations-page lv-wa-section">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 900, color: "var(--lv-danger)", letterSpacing: ".12em", textTransform: "uppercase" }}>LAND VIEW · WHATSAPP</div>
          <h2 style={{ margin:"5px 0 7px",fontSize:22,color:"var(--lv-text-strong)" }}>{view==="routing"?"Routing & templates":view==="logs"?"Message logs":"Delivery queues"}</h2>
          <p style={{ margin: 0, color: "var(--lv-text-muted)", lineHeight: 1.6, maxWidth: 760 }}>One control layer for Project Management, Finance, Billing, Site Visit and client WhatsApp delivery. Queue failures no longer need to be hunted down in separate modules.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {view==="delivery" && ops?.stats.retrySafe ? <button className="lv-wa-btn lv-wa-btn-danger" data-lv-button="danger-solid" type="button" style={redButton} disabled={paused || working === "retry-all"} onClick={() => post("retry_all_failed", {}, "retry-all")}>{working === "retry-all" ? "Retrying…" : `Retry ${ops.stats.retrySafe} verified pre-send failures`}</button> : null}
          <button className="lv-wa-btn" data-lv-button="secondary" type="button" style={button} disabled={loading} onClick={() => loadOps()}>{loading ? "Refreshing…" : "Refresh"}</button>
        </div>
      </div>

      {view==="delivery" && <section style={{...card,marginTop:18,padding:14}}><strong>Site Visit delivery reconciliation</strong><p style={{margin:"6px 0",color:"var(--lv-text-muted)"}}>Review the persistent employee queue, missing client notifications and uncertain deliveries separately. Historical missing notifications are never automatically resent.</p><Link href="/admin/site-visits">Open Site Visit delivery status</Link></section>}
      {error ? <div style={{ marginTop: 18, border: "1px solid #fecaca", borderRadius: 12, background: "#fef2f2", color: "var(--lv-danger)", padding: 13 }}>{error}</div> : null}

      <div style={{ marginTop: 22, display: "flex", gap: 8, overflowX: "auto", paddingBottom: 3 }}>
        {tabs.map((item) => (
          <button className={`lv-wa-tab ${tab === item.key ? "is-active" : ""}`} type="button" aria-pressed={tab === item.key} key={item.key} onClick={() => setTab(item.key)} style={{ border: tab === item.key ? "1px solid #b91c1c" : "1px solid #e2e8f0", background: tab === item.key ? "#fef2f2" : "#fff", color: tab === item.key ? "#991b1b" : "#475569", borderRadius: 999, padding: "8px 12px", fontWeight: 800, fontSize: 12, whiteSpace: "nowrap", cursor: "pointer" }}>
            {item.label}{item.count ? ` · ${item.count}` : ""}
          </button>
        ))}
      </div>

      {view!=="routing" && <div className="lv-wa-filter-row"><input aria-label="Search delivery messages" placeholder="Search messages, project or error" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Queue" value={queueFilter} onChange={e=>setQueueFilter(e.target.value)}><option value="all">All outboxes</option><option value="finance">Finance</option><option value="site">Legacy site</option><option value="client">Client</option></select><select aria-label="Delivery status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">All statuses</option><option value="pending">Queued</option><option value="sending">Sending</option><option value="failed">Failed</option><option value="review">Review required</option><option value="sent">Sent</option><option value="suppressed">Suppressed</option></select><small>Recent outbox records only; see Overview for exact totals.</small></div>}
      {tab === "overview" ? (
        <>
          <div style={{ marginTop: 18, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12 }}>
            <StatCard label="Sent Today" value={ops?.stats.sentToday || 0} detail="Delivered across all queues" />
            <StatCard label="In Queue" value={ops?.stats.queued || 0} detail={`${ops?.stats.retrying || 0} currently retrying`} />
            <StatCard label="Failed" value={ops?.stats.failed || 0} detail="Needs admin attention" danger={Boolean(ops?.stats.failed)} />
            <StatCard label="Suppressed" value={ops?.stats.suppressed || 0} detail="Blocked by notification rules" />
          </div>

          <section style={{ ...card, marginTop: 18, overflow: "hidden" }}>
            <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--lv-border-default)", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
              <div><h2 style={{ margin: 0, fontSize: 18 }}>Recent Delivery Activity</h2><div style={{ marginTop: 4, color: "var(--lv-text-muted)", fontSize: 12 }}>Finance, Site Visit and client queues in one timeline.</div></div>
              <button className="lv-wa-btn" data-lv-button="secondary" type="button" style={button} onClick={() => setTab("log")}>Open Full Log</button>
            </div>
            {messageTable(recent)}
          </section>

          <section style={{ ...card, marginTop: 18, padding: 18 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>How delivery works now</h2>
            <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10 }}>
              {["Event created", "Rule + duplicate check", "Queue", "WhatsApp sender", "Sent / retry / failed", "Activity log"].map((label, index) => (
                <div key={label} style={{ border: "1px solid var(--lv-border-default)", borderRadius: 11, background: "var(--lv-surface-muted)", padding: 12 }}>
                  <div style={{ fontSize: 10, color: "var(--lv-danger)", fontWeight: 900 }}>0{index + 1}</div>
                  <div style={{ marginTop: 4, fontWeight: 800, color: "var(--lv-text-strong)", fontSize: 13 }}>{label}</div>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}

      {tab === "log" ? <section style={{ ...card, marginTop: 18, overflow: "hidden" }}>{messageTable(filtered)}</section> : null}

      {tab === "failed" ? (
        <section style={{ ...card, marginTop: 18, overflow: "hidden" }}>
          <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--lv-border-default)" }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Failed Messages</h2>
            <p style={{ margin: "5px 0 0", color: "var(--lv-text-muted)", fontSize: 12 }}>Automatic retries apply only to confirmed pre-send failures. Historical or uncertain failures require review and are not eligible for bulk retry.</p>
          </div>
          {messageTable(failed)}
        </section>
      ) : null}

      {tab === "rules" ? (
        <section style={{ ...card, marginTop: 18, overflow: "hidden" }}>
          <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--lv-border-default)" }}><h2 style={{ margin: 0, fontSize: 18 }}>Notification Rules</h2><p style={{ margin: "5px 0 0", color: "var(--lv-text-muted)", fontSize: 12 }}>Turn event types on/off and set delivery priority. Disabled events are recorded as suppressed and are never handed to WhatsApp.</p></div>
          <div>
            {(ops?.rules || []).map((row) => (
              <div key={row.event_key} style={{ padding: "14px 18px", borderTop: "1px solid var(--lv-border-default)", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: 14, alignItems: "center" }}>
                <div><div style={{ fontWeight: 900, color: "var(--lv-text-strong)" }}>{row.label}</div><div style={{ marginTop: 4, color: "var(--lv-text-muted)", fontSize: 11 }}>{row.module} · {row.event_key} · {row.recipient_group_slug || "default recipient"}</div></div>
                <select value={row.priority} disabled={working === `rule:${row.event_key}`} onChange={(event) => post("update_rule", { eventKey: row.event_key, priority: event.target.value }, `rule:${row.event_key}`)} style={{ border: "1px solid #cbd5e1", borderRadius: 9, padding: 9, background: "var(--lv-surface-panel)" }}>
                  <option value="critical">Critical</option><option value="important">Important</option><option value="routine">Routine</option>
                </select>
                <label style={{ display: "flex", gap: 9, alignItems: "center", justifyContent: "flex-end", fontSize: 12, fontWeight: 800, color: row.enabled ? "#166534" : "#991b1b" }}>
                  <input type="checkbox" checked={row.enabled} disabled={working === `rule:${row.event_key}`} onChange={(event) => post("update_rule", { eventKey: row.event_key, enabled: event.target.checked }, `rule:${row.event_key}`)} />
                  {row.enabled ? "Enabled" : "Disabled"}
                </label>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "templates" ? (
        <div style={{ marginTop: 18, display: "grid", gap: 14 }}>
          <div className="lv-wa-alert is-warning" style={{ ...card, padding: 16, background: "#fff7ed", borderColor: "#fed7aa", color: "var(--lv-warning)", fontSize: 12, lineHeight: 1.6 }}><strong>Live wrapper templates.</strong> Keep <code>{"{{message}}"}</code> in the template. LAND VIEW injects the event-specific finance/site/client content at that position, so you can safely add a short header or footer without rebuilding each formatter.</div>
          {(ops?.templates || []).map((row) => {
            const draft = templateDrafts[row.template_key] ?? row.body;
            const valid = draft.includes("{{message}}");
            return (
              <section key={row.template_key} style={{ ...card, padding: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
                  <div><h3 style={{ margin: 0, fontSize: 16 }}>{row.label}</h3><div style={{ marginTop: 4, color: "var(--lv-text-muted)", fontSize: 11 }}>{row.module} · {row.template_key}</div></div>
                  <StatusBadge value={row.enabled ? "sent" : "suppressed"} />
                </div>
                <textarea value={draft} onChange={(event) => setTemplateDrafts((prev) => ({ ...prev, [row.template_key]: event.target.value }))} rows={5} maxLength={4000} style={{ width: "100%", boxSizing: "border-box", marginTop: 12, border: valid ? "1px solid #cbd5e1" : "1px solid #ef4444", borderRadius: 10, padding: 11, resize: "vertical", font: "inherit", lineHeight: 1.5 }} />
                <div style={{ marginTop: 9, display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                  <span style={{ color: valid ? "#64748b" : "#b91c1c", fontSize: 11 }}>{valid ? "Ready — event content will be injected at {{message}}." : "Template must contain {{message}}."}</span>
                  <button className="lv-wa-btn lv-wa-btn-danger" data-lv-button="danger-solid" type="button" style={redButton} disabled={!valid || working === `template:${row.template_key}`} onClick={() => post("update_template", { templateKey: row.template_key, body: draft }, `template:${row.template_key}`)}>{working === `template:${row.template_key}` ? "Saving…" : "Save Template"}</button>
                </div>
              </section>
            );
          })}
        </div>
      ) : null}

      {tab === "groups" ? (
        <section style={{ ...card, marginTop: 18, overflow: "hidden" }}>
          <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--lv-border-default)" }}><h2 style={{ margin: 0, fontSize: 18 }}>Recipient Groups</h2><p style={{ margin: "5px 0 0", color: "var(--lv-text-muted)", fontSize: 12 }}>Static LAND VIEW destinations are managed here. Project and client destinations stay dynamic and continue using each project/client record.</p></div>
          {(ops?.groups || []).map((row) => {
            const editable = row.destination_kind === "group";
            return (
              <div key={row.slug} style={{ padding: "14px 18px", borderTop: "1px solid var(--lv-border-default)", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: 14, alignItems: "center" }}>
                <div><div style={{ fontWeight: 900 }}>{row.name}</div><div style={{ marginTop: 4, color: "var(--lv-text-muted)", fontSize: 11 }}>{row.slug} · {row.destination_kind} · sender {row.sender_employee_id || "default"}</div></div>
                <input value={editable ? (groupDrafts[row.slug] ?? row.target ?? "") : "Resolved from project/client"} disabled={!editable} onChange={(event) => setGroupDrafts((prev) => ({ ...prev, [row.slug]: event.target.value }))} style={{ border: "1px solid #cbd5e1", borderRadius: 9, padding: 9, background:"var(--lv-surface-panel)",color:"var(--lv-text-primary)" }} />
                {editable ? <button className="lv-wa-btn" data-lv-button="secondary" type="button" style={button} disabled={working === `group:${row.slug}`} onClick={() => post("update_group", { slug: row.slug, target: groupDrafts[row.slug] ?? row.target ?? "" }, `group:${row.slug}`)}>{working === `group:${row.slug}` ? "Saving…" : "Save"}</button> : <span style={{ color: "var(--lv-success)", fontWeight: 800, fontSize: 11, textAlign: "right" }}>DYNAMIC</span>}
              </div>
            );
          })}
        </section>
      ) : null}

      <div style={{ marginTop: 16, color: "var(--lv-text-muted)", fontSize: 11, textAlign: "right" }}>{ops?.generatedAt ? `Last refreshed ${when(ops.generatedAt)}` : ""}</div>
    </div>
  );
}
