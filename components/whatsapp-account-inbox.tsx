"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import EmployeeWhatsAppConnect from "@/components/employee-whatsapp-connect";
import WhatsAppConnectionHealth from "@/components/whatsapp-connection-health";

type PairState = {
  connection: string;
  paired: boolean;
  qrAvailable: boolean;
  qrDataUrl?: string | null;
  lastError?: string | null;
  retryAfterMs?: number;
  sendingPaused?: boolean;
  qrExpiresAt?: string | null;
  resetStage?: string | null;
  resetRequestId?: string | null;
};
type Conversation = {
  id: string;
  phone_number?: string;
  client_name?: string;
  project_code?: string;
  human_handoff?: boolean;
  verified_at?: string | null;
  unread_count?: number;
  last_message_at?: string | null;
  assigned_employee_id?:string|null;
  auto_reply_enabled?:boolean;
  reply_language?:string;
};
type Message = {
  id: string;
  direction: "inbound" | "outbound";
  message_type?: string;
  body?: string;
  sent_at?: string;
  delivery_status?:string|null;
};

function statusText(state: PairState | null, loading: boolean) {
  if (loading && !state) return "Checking…";
  if (!state) return "Unavailable";
  if (state.paired) return "Connected";
  if (state.qrAvailable) return "Waiting for QR scan";
  if (state.connection === "logged_out") return "Pairing reset required";
  if (state.connection === "resetting") return "Resetting linked device…";
  if (state.connection === "reset_failed") return "Reset failed — try again";
  if (state.connection === "service_waking") return "Server waking / temporarily unreachable";
  if (state.connection === "status_unavailable") return "Could not check connection";
  if (state.connection === "service_error") return "Service unavailable";
  if (state.connection === "error") return "Connection failed — retrying";
  if (state.connection === "conflict_backoff") return "Connection overlap — reconnecting safely";
  if (state.connection === "disconnected") return "Reconnecting…";
  return "Preparing connection";
}
function when(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleString();
}

function BotCard({
  title,
  description,
  state,
  loading,
  error,
  onReset,
  resetting,
  dedicated,
  allowReset = false,
}: {
  title: string;
  description: string;
  state: PairState | null;
  loading: boolean;
  error: string;
  onReset: () => void;
  resetting: boolean;
  dedicated?: boolean;
  allowReset?: boolean;
}) {
  const [clock,setClock]=useState(Date.now());
  useEffect(()=>{ const t=window.setInterval(()=>setClock(Date.now()),1000);return()=>window.clearInterval(t); },[]);
  const qrRemaining=Math.max(0,Math.ceil((Date.parse(state?.qrExpiresAt||"")-clock)/1000))||0;
  const label = statusText(state, loading);
  const offlineStates = ["service_error", "status_unavailable", "error", "reset_failed", "disconnected"];
  const badgeLabel = state?.paired ? "READY"
    : state?.qrAvailable ? "PAIR NOW"
    : state?.connection === "service_waking" ? "WAKING"
    : state?.connection === "conflict_backoff" ? "WAITING"
    : state?.connection === "logged_out" ? "PAIRING"
    : offlineStates.includes(state?.connection || "") ? "OFFLINE" : "STARTING";
  const details = error || (!state?.paired && offlineStates.includes(state?.connection || "") ? String(state?.lastError || "").slice(0, 300) : "");
  const canReset = allowReset && Boolean(state) && !loading && !["resetting","service_waking","conflict_backoff","status_unavailable","service_error","lease_waiting"].includes(state?.connection||"");
  return (
    <section className="lv-wa-card lv-wa-bot-card" style={{ border: "1px solid var(--lv-border-default)", borderRadius: 16, background: "var(--lv-surface-panel)", padding: 22, boxShadow: "0 8px 30px rgba(15,23,42,.05)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>{title}</h2>
          <p style={{ margin: "7px 0 0", color: "var(--lv-text-muted)", lineHeight: 1.55 }}>{description}</p>
        </div>
        <span className={`lv-wa-badge ${state?.paired ? "is-success" : state?.qrAvailable ? "is-warning" : "is-muted"}`} style={{ padding: "7px 11px", borderRadius: 999, fontSize: 12, fontWeight: 800, whiteSpace: "nowrap", background: state?.paired ? "#dcfce7" : state?.qrAvailable ? "#fef3c7" : "#e2e8f0", color: state?.paired ? "#166534" : state?.qrAvailable ? "#92400e" : "#334155" }}>
          {badgeLabel}
        </span>
      </div>

      <div style={{ marginTop: 18, fontSize: 13, color: "var(--lv-text-muted)" }}>Connection Status</div>
      <div style={{ marginTop: 3, fontSize: 20, fontWeight: 800 }}>{label}</div>

      {details ? <div className="lv-wa-alert is-danger" role="alert" style={{ marginTop: 15, padding: 12, borderRadius: 10, background: "#fef2f2", color: "var(--lv-danger)" }}>{details}</div> : null}

      {state?.paired ? (
        <div className="lv-wa-alert is-success" style={{ marginTop: 18, padding: 14, borderRadius: 12, background: "#f0fdf4", border: "1px solid #bbf7d0", color: "var(--lv-success)", lineHeight: 1.55 }}>
          <strong>Connected.</strong> {dedicated ? "Clients can message this LAND VIEW number and queued client updates can be delivered." : "Admin, EMP-0002, client updates, project finance and Site Visit messaging are ready."}
        </div>
      ) : state?.qrDataUrl && qrRemaining>0 ? (
        <div className="lv-wa-qr-row" style={{ marginTop: 20, display: "grid", gridTemplateColumns: "minmax(210px, 300px) 1fr", gap: 20, alignItems: "center" }}>
          <div className="lv-wa-qr-frame" style={{ border: "1px solid var(--lv-border-default)", borderRadius: 14, padding: 10, textAlign: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={state.qrDataUrl} alt={`${title} pairing QR`} style={{ width: "100%", maxWidth: 280, height: "auto" }} />
          </div>
          <div className="lv-wa-qr-help" style={{ color: "var(--lv-text-primary)", lineHeight: 1.7 }}>
            <strong>{dedicated ? "Scan using the dedicated LAND VIEW client WhatsApp number." : "Scan using your Admin / EMP-0002 WhatsApp number."}</strong>
            <div style={{ marginTop: 7 }}>WhatsApp → Linked devices → Link a device → scan the QR. · {qrRemaining}s display remaining</div>
            {dedicated ? <div style={{ marginTop: 8, color: "var(--lv-warning)" }}>Do not scan this client QR from the same account used for the internal Site Visit bot.</div> : null}
          </div>
        </div>
      ) : (
        <div className="lv-wa-alert is-muted" style={{ marginTop: 18, padding: 14, borderRadius: 12, background: "var(--lv-surface-muted)", color: "var(--lv-text-secondary)" }}>
          {state?.connection === "service_waking"
            ? "The WhatsApp server is starting or briefly unreachable. Status refreshes automatically; do not reset pairing."
            : state?.connection === "conflict_backoff"
              ? "Another WhatsApp connection was detected. Retrying with a delay to avoid repeatedly disconnecting your account. Your pairing remains saved."
              : state?.connection === "logged_out"
                ? "The linked device was logged out. Re-pair only after confirming the device is no longer linked in WhatsApp."
                : state?.connection === "status_unavailable"
                  ? "Could not retrieve the server status. Try Refresh. Your saved pairing has not been changed."
                  : "Preparing a secure WhatsApp session. Status updates automatically."}
        </div>
      )}

      {state?.connection==="resetting" && <p role="status">Reset progress: {String(state.resetStage||"stopping connection").replaceAll("_"," ")}</p>}
      <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--lv-border-default)" }}>
        <button className="lv-wa-btn lv-wa-btn-danger-soft" data-lv-button="danger" type="button" onClick={onReset} disabled={resetting || !canReset} title={!canReset ? "A reset is already in progress." : "Reset the linked WhatsApp device"} style={{ border: "1px solid #fecaca", color: "var(--lv-danger)", background: "var(--lv-surface-panel)", borderRadius: 9, padding: "9px 12px", cursor: "pointer", fontWeight: 700 }}>
          {resetting || state?.connection === "resetting" ? "Resetting…" : "Reset / New QR"}
        </button>
      </div>
    </section>
  );
}

export default function WhatsAppAccountInbox({view}:{view:"accounts"|"inbox"|"diagnostics"}) {
  const [siteState, setSiteState] = useState<PairState | null>(null);
  const [accountRole, setAccountRole] = useState("");
  const [employees,setEmployees]=useState<Array<{employeeId:string;name:string}>>([]);
  const [selectedEmployee,setSelectedEmployee]=useState("");
  const [accountsError,setAccountsError]=useState("");
  useEffect(()=>{if(accountRole!=="admin"||view==="inbox")return;let live=true;fetch("/api/admin/whatsapp?mode=employees",{cache:"no-store",credentials:"same-origin"}).then(async r=>{const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Employee accounts unavailable");if(live)setEmployees(j.data||[]);}).catch(e=>{if(live)setAccountsError(String(e.message||e));});return()=>{live=false;};},[accountRole,view]);
  const [loading, setLoading] = useState(true);
  const [siteError, setSiteError] = useState("");
  const [resetting, setResetting] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [reply, setReply] = useState("");
  const selectedIdRef=useRef("");
  const conversationRequest=useRef(false);
  const messageGeneration=useRef(0);
  const [search,setSearch]=useState("");
  const [inboxFilter,setInboxFilter]=useState("all");
  const [automation,setAutomation]=useState<{enabled:boolean;paused:boolean;effective:boolean}|null>(null);
  const [automationError,setAutomationError]=useState("");
  const [automationBusy,setAutomationBusy]=useState(false);
  const [readBusy,setReadBusy]=useState(false);
  const replyRequest=useRef<{id:string;conversationId:string;body:string}|null>(null);
  const replyInFlight=useRef(false);
  const [replyNotice,setReplyNotice]=useState("");
  const [assignees,setAssignees]=useState<Array<{id:string;code:string;name:string}>>([]);
  const [settingsBusy,setSettingsBusy]=useState(false);
  const [deliveryHistory,setDeliveryHistory]=useState<Array<{id:string;status:string;source:string;attempt_count:number;last_error?:string;created_at?:string;sent_at?:string}>>([]);
  const [historyError,setHistoryError]=useState("");
  useEffect(()=>{if(view!=="inbox")return;let live=true;fetch("/api/admin/whatsapp/client?mode=assignees",{cache:"no-store"}).then(r=>r.json()).then(j=>{if(live&&j.success)setAssignees(j.data||[]);}).catch(()=>{});return()=>{live=false;};},[view]);
  const [sending, setSending] = useState(false);
  const [inboxError, setInboxError] = useState("");
  const statusRequestInFlight = useRef<AbortController | null>(null);
  const resetInFlight = useRef(false);
  const statusGeneration = useRef(0);
  const currentStatus = useRef<PairState | null>(null);

  const selected = useMemo(() => conversations.find((row) => row.id === selectedId) || null, [conversations, selectedId]);
  const unreadTotal = useMemo(() => conversations.reduce((sum, row) => sum + Number(row.unread_count || 0), 0), [conversations]);

  async function loadStatus() {
    // The status endpoint may need to wake a sleeping Render instance. Never
    // start another poll while the previous request is still in flight.
    if (statusRequestInFlight.current || resetInFlight.current) return;
    const generation = statusGeneration.current;
    const controller = new AbortController();
    statusRequestInFlight.current = controller;

    const requestStatus = async (url: string, label: string, setState: (value: PairState) => void, setError: (value: string) => void) => {
      try {
        const response = await fetch(url, {
          cache: "no-store",
          credentials: "same-origin",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55_000)]),
        });
        const json = await response.json().catch(() => null);
        if (!response.ok || !json?.success) throw new Error(json?.error || `Could not load ${label}.`);
        if (generation !== statusGeneration.current) return;
        currentStatus.current = json.data;
        setState(json.data);
        setError("");
      } catch (err: any) {
        if (controller.signal.aborted || generation !== statusGeneration.current) return;
        const message = String(err?.message || `Could not load ${label}.`);
        setState({ connection: "status_unavailable", paired: false, qrAvailable: false, lastError: message });
        setError(message);
      }
    };

    try {
      // All client, finance and Site Visit messaging uses one central Admin session.
      await requestStatus("/api/admin/whatsapp", "Admin bot", setSiteState, setSiteError);
    } finally {
      setLoading(false);
      if (statusRequestInFlight.current === controller) statusRequestInFlight.current = null;
    }
  }

  async function loadConversations() {
    if(view!=="inbox"||conversationRequest.current)return;
    conversationRequest.current=true;
    try {
      const response = await fetch("/api/admin/whatsapp/client?mode=conversations", { cache: "no-store" });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(json?.error || "Could not load client conversations.");
      const rows = Array.isArray(json.data) ? json.data : [];
      setConversations(rows);
      setInboxError("");
      // Only an explicit conversation selection marks that conversation read.
    } catch (err: any) {
      setInboxError(String(err?.message || "Could not load client conversations."));
    } finally {conversationRequest.current=false;}
  }

  async function loadMessages(id = selectedId) {
    if (!id || view!=="inbox") { setMessages([]); return; }
    const generation=++messageGeneration.current;
    try {
      const response = await fetch(`/api/admin/whatsapp/client?mode=messages&conversationId=${encodeURIComponent(id)}`, { cache: "no-store" });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(json?.error || "Could not load messages.");
      if(generation!==messageGeneration.current || selectedIdRef.current!==id)return;
      setMessages(Array.isArray(json.data) ? json.data : []);
      setInboxError("");
      // Fetching history is read-only; explicit Mark read is separate.
      try{const r=await fetch(`/api/admin/whatsapp/client?mode=delivery-history&conversationId=${encodeURIComponent(id)}`,{cache:"no-store"});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"History unavailable");if(generation===messageGeneration.current&&selectedIdRef.current===id){setDeliveryHistory(j.data||[]);setHistoryError("");}}catch(e){if(generation===messageGeneration.current&&selectedIdRef.current===id)setHistoryError("Delivery history unavailable.");}
    } catch (err: any) {
      if(generation===messageGeneration.current && selectedIdRef.current===id)setInboxError(String(err?.message || "Could not load messages."));
    }
  }

  async function resetPairing() {
    if (resetInFlight.current || currentStatus.current?.connection === "resetting") return;
    if (!window.confirm("Reset the Admin / EMP-0002 linked device? Finance and client messages will pause until it reconnects. Other employee sessions are unaffected.")) return;
    resetInFlight.current = true;
    statusGeneration.current += 1;
    statusRequestInFlight.current?.abort();
    statusRequestInFlight.current = null;
    const pending: PairState = { connection: "resetting", paired: false, qrAvailable: false, qrDataUrl: null };
    currentStatus.current = pending;
    setSiteState(pending);
    setSiteError("");
    setLoading(false);
    setResetting(true);
    try {
      const response = await fetch("/api/admin/whatsapp", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reset", requestId: crypto.randomUUID() }), signal: AbortSignal.timeout(80_000) });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw Error(json?.error || "Could not reset pairing.");
      currentStatus.current = json.data;
      setSiteState(json.data);
    } catch (err: any) {
      const failed: PairState = { connection: "status_unavailable", paired: false, qrAvailable: false, lastError: String(err?.message || err) };
      currentStatus.current = failed;
      setSiteState(failed);
      setSiteError(failed.lastError || "Could not reset pairing.");
    } finally {
      resetInFlight.current = false;
      setResetting(false);
      window.setTimeout(() => void loadStatus(), 1000);
    }
  }

  async function sendReply() {
    const body = reply.trim();
    if (!selectedId || !body || sending || replyInFlight.current || siteState?.sendingPaused !== false || automation?.paused!==false || !selected?.human_handoff) return;
    const target=selectedId;
    if(!replyRequest.current||replyRequest.current.conversationId!==target||replyRequest.current.body!==body)replyRequest.current={id:crypto.randomUUID(),conversationId:target,body};
    replyInFlight.current=true;
    setReplyNotice("");setSending(true);
    try {
      const response = await fetch("/api/admin/whatsapp/client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reply", conversationId: target, message: body,requestId:replyRequest.current.id }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(json?.error || "Could not queue WhatsApp reply.");
      replyRequest.current=null;
      if(selectedIdRef.current===target){setReply("");setReplyNotice("Reply queued; awaiting delivery confirmation.");await loadMessages(target);}
    } catch (err: any) { setInboxError(String(err?.message || "Could not send reply.")); }
    finally { replyInFlight.current=false;setSending(false); }
  }

  async function markRead(){
    const target=selectedId;const latest=messages.filter(m=>m.direction==="inbound"&&m.sent_at).map(m=>m.sent_at!).sort().at(-1);
    if(!target||!latest||readBusy)return;setReadBusy(true);
    try{const r=await fetch("/api/admin/whatsapp/client",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"mark-read",conversationId:target,lastSeenInboundAt:latest})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Could not mark read");await loadConversations();if(!j.data?.markedRead&&selectedIdRef.current===target)setReplyNotice("New messages arrived. Refresh and mark read again.");}
    catch(e){setInboxError(e instanceof Error?e.message:"Could not mark read");}finally{setReadBusy(false);}
  }
  useEffect(()=>{
    if(view!=="inbox")return;let live=true;let pending=false;const load=async()=>{if(pending||!live)return;pending=true;try{const r=await fetch("/api/admin/whatsapp/client?mode=automation",{cache:"no-store",signal:AbortSignal.timeout(20000)});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Unavailable");if(live){setAutomation(j.data);setAutomationError("");}}catch{if(live){setAutomation(null);setAutomationError("Automation status unavailable; replies disabled.");}}finally{pending=false;}};
    void load();const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void load();},15000);return()=>{live=false;window.clearInterval(timer);};
  },[view]);
  async function changeAutomation(enabled:boolean){
    if(automationBusy||accountRole!=="admin"||!window.confirm((enabled?"Enable":"Disable")+" automatic replies? Maintenance mode will remain unchanged."))return;
    setAutomationBusy(true);try{const r=await fetch("/api/admin/whatsapp/client",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"automation-settings",enabled})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Setting failed");setAutomation(j.data);setAutomationError("");}catch(e){setAutomationError(e instanceof Error?e.message:"Setting failed");}finally{setAutomationBusy(false);}
  }
  async function saveConversationSettings(changes:Record<string,unknown>){
    if(!selectedId||settingsBusy)return;const target=selectedId;setSettingsBusy(true);
    try{const r=await fetch("/api/admin/whatsapp/client",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"conversation-settings",conversationId:target,...changes})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Could not save settings");setConversations(rows=>rows.map(row=>row.id===target?{...row,assigned_employee_id:j.data.assignedEmployeeId,auto_reply_enabled:j.data.autoReplyEnabled,reply_language:j.data.replyLanguage}:row));}catch(e){setInboxError(e instanceof Error?e.message:"Could not save settings");}finally{setSettingsBusy(false);}
  }
  async function setHandoff(enabled: boolean) {
    if (!selectedId) return;
    try {
      const response = await fetch("/api/admin/whatsapp/client", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "handoff", conversationId: selectedId, enabled }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(json?.error || "Could not update handoff.");
      setConversations((rows) => rows.map((row) => row.id === selectedId ? { ...row, human_handoff: enabled } : row));
    } catch (err: any) { setInboxError(String(err?.message || "Could not update handoff.")); }
  }

  useEffect(() => {
    fetch("/api/account", { credentials: "same-origin", cache: "no-store" })
      .then((response) => response.json())
      .then((json) => setAccountRole(String(json?.data?.role || "").trim().toLowerCase()))
      .catch(() => setAccountRole(""));
    if(view!=="diagnostics")void loadStatus(); if(view==="inbox")void loadConversations();
    let lastPoll = Date.now();
    const statusTimer = window.setInterval(() => {
      const state = currentStatus.current;
      const delay = state?.paired ? 15_000 : Math.max(3000, Math.min(60_000, Number(state?.retryAfterMs) || 3000));
      if (view!=="diagnostics" && document.visibilityState==="visible" && Date.now() - lastPoll >= delay && !resetInFlight.current) { lastPoll = Date.now(); void loadStatus(); }
    }, 3000);
    const inboxTimer = window.setInterval(()=>{if(view==="inbox"&&document.visibilityState==="visible")void loadConversations();},12000);
    return () => { window.clearInterval(statusTimer); window.clearInterval(inboxTimer); statusRequestInFlight.current?.abort(); statusGeneration.current+=1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    if (!selectedId || view!=="inbox") return;
    loadMessages(selectedId);
    const timer = window.setInterval(() => {if(document.visibilityState==="visible")void loadMessages(selectedId);},12000);
    return () => {window.clearInterval(timer);messageGeneration.current+=1;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId,view]);

  return (
    <div className="lv-wa-page lv-wa-pair-page lv-wa-section">
      <div className="lv-wa-section-heading"><div><h2>{view==="accounts"?"WhatsApp accounts":view==="inbox"?"Client inbox":"Connection diagnostics"}</h2><p>{view==="accounts"?"Manage linked devices and verify the registered sender.":view==="inbox"?"Read and manage client conversations.":"Read-only session health and recent connection history."}</p></div>{view!=="diagnostics"&&<button className="lv-wa-control" type="button" onClick={()=>{void loadStatus();if(view==="inbox")void loadConversations();}} disabled={loading}>Refresh</button>}</div>
      {view!=="diagnostics" && siteState?.sendingPaused !== false && <div role="status" style={{marginTop:16,padding:12,border:"1px solid var(--lv-border-default)",borderRadius:10,color:"var(--lv-text-primary)",background:"var(--lv-surface-panel)"}}><strong>WhatsApp delivery paused / not verified.</strong> Connections may be managed, but sending requires explicit reactivation.</div>}
      {view==="accounts" && <>
      {accountRole === "manager" ? (
        <section style={{ marginTop: 24 }}>
          <div style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Management WhatsApp Connection</h2>
            <p style={{ margin: "6px 0 0", color: "var(--lv-text-muted)", lineHeight: 1.55 }}>This connection uses the employee ID linked to the Management account, so Site Visit group messages are sent from the Manager&apos;s own WhatsApp session.</p>
          </div>
          <EmployeeWhatsAppConnect />
        </section>
      ) : null}

      <div className="lv-wa-bot-grid" style={{ marginTop: 24, display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 18 }}>
        <BotCard title="Admin Bot · EMP-0002" description="Your WhatsApp number. This single session sends Admin and EMP-0002 messages, client project updates/replies, project finance updates and Site Visit announcements." state={siteState} loading={loading} error={siteError} onReset={resetPairing} resetting={resetting} allowReset={accountRole==="admin"} />
      </div>

      {accountRole==="admin" && <section className="lv-wa-card" style={{marginTop:22,border:"1px solid var(--lv-border-default)",borderRadius:16,padding:18,background:"var(--lv-surface-panel)"}}><h2 style={{margin:"0 0 8px",fontSize:20}}>Employee WhatsApp accounts</h2><p style={{color:"var(--lv-text-muted)",margin:"0 0 12px"}}>Select an active employee to inspect their linked device or request a new QR. No other session will be reset.</p><label htmlFor="employee-wa-select">Employee account</label><select id="employee-wa-select" value={selectedEmployee} onChange={e=>setSelectedEmployee(e.target.value)} style={{display:"block",width:"100%",maxWidth:420,margin:"8px 0 14px",padding:10,color:"var(--lv-text-primary)",background:"var(--lv-surface-panel)",border:"1px solid var(--lv-border-default)",borderRadius:8}}><option value="">Select employee</option>{employees.map(e=><option key={e.employeeId} value={e.employeeId}>{e.employeeId} · {e.name}</option>)}</select>{accountsError&&<p role="alert">{accountsError}</p>}{selectedEmployee&&<EmployeeWhatsAppConnect key={selectedEmployee} employeeId={selectedEmployee}/>}</section>}
      </>}
      {view==="diagnostics" && (accountRole==="admin"?<WhatsAppConnectionHealth employees={employees} selectedEmployee={selectedEmployee} onSelect={setSelectedEmployee}/>:<p>Connection diagnostics are available to Admin.</p>)}
      {view==="inbox" && <section className="lv-wa-card lv-wa-inbox-card" style={{ marginTop: 22, border: "1px solid var(--lv-border-default)", borderRadius: 16, background: "var(--lv-surface-panel)", overflow: "hidden", boxShadow: "0 8px 30px rgba(15,23,42,.05)" }}>
        <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--lv-border-default)", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Client Inbox</h2>
            <div style={{ marginTop: 4, color: "var(--lv-text-muted)", fontSize: 13 }}>{unreadTotal ? `${unreadTotal} unread message${unreadTotal === 1 ? "" : "s"}` : "No unread messages"}</div>
          </div>
          <div style={{ fontSize: 12, color: "var(--lv-text-muted)" }}>Auto-refreshes</div>
        </div>

        <div className="lv-wa-maintenance"><strong>Automatic replies: {automation?automation.effective?"Database policy enabled":automation.enabled?"Configured on · paused":"Disabled":"Unverified"}</strong><span>Incoming messages are saved during maintenance. No automatic reply is queued while paused. The hosting-level auto-reply safeguard must also permit delivery.</span>{accountRole==="admin"&&automation&&<button className="lv-wa-control" type="button" disabled={automationBusy} onClick={()=>void changeAutomation(!automation.enabled)}>{automation.enabled?"Disable auto-replies":"Enable auto-replies"}</button>}</div>
        {automationError&&<p role="alert">{automationError}</p>}
        {inboxError ? <div className="lv-wa-alert is-danger" role="alert" style={{ margin: 16, padding: 12, borderRadius: 10, background: "#fef2f2", color: "var(--lv-danger)" }}>{inboxError}</div> : null}

        <div className="lv-wa-inbox-grid" style={{ display: "grid", gridTemplateColumns: "minmax(260px,340px) minmax(0,1fr)", minHeight: 520 }}>
          <aside className="lv-wa-conversations" aria-label="Client conversations" style={{ borderRight: "1px solid var(--lv-border-default)", background: "var(--lv-surface-muted)", overflowY: "auto", maxHeight: 680 }}>
            <div className="lv-wa-inbox-filters"><input aria-label="Search conversations" placeholder="Search client, project or phone" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filter conversations" value={inboxFilter} onChange={e=>setInboxFilter(e.target.value)}><option value="all">All conversations</option><option value="unread">Unread</option><option value="handoff">Human handoff</option><option value="unverified">Unverified</option></select></div>
            {!conversations.length ? <div style={{ padding: 22, color: "var(--lv-text-muted)", lineHeight: 1.6 }}>No client conversations yet. Once the central Admin number is paired, incoming client messages will appear here.</div> : conversations.filter(row=>[row.client_name,row.project_code,row.phone_number].join(" ").toLowerCase().includes(search.trim().toLowerCase())&&(inboxFilter==="all"||inboxFilter==="unread"&&Number(row.unread_count||0)>0||inboxFilter==="handoff"&&row.human_handoff||inboxFilter==="unverified"&&!row.verified_at)).map((row) => (
              <button className={`lv-wa-conversation ${row.id === selectedId ? "is-selected" : ""}`} type="button" aria-pressed={row.id === selectedId} key={row.id} onClick={() => {if(selectedIdRef.current!==row.id){messageGeneration.current+=1;selectedIdRef.current=row.id;setMessages([]);setDeliveryHistory([]);setHistoryError("");setReply("");setReplyNotice("");setSelectedId(row.id);}}} style={{ width: "100%", textAlign: "left", border: 0, borderBottom: "1px solid var(--lv-border-default)", padding: "14px 16px", cursor: "pointer", background: row.id === selectedId ? "var(--lv-surface-panel)" : "transparent" }}>
                <div style={{ display: "flex", gap: 8, justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ color: "var(--lv-text-strong)" }}>{row.client_name || row.phone_number || "Unknown client"}</strong>
                  {Number(row.unread_count || 0) > 0 ? <span style={{ minWidth: 22, height: 22, borderRadius: 999, background: "#0f172a", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800 }}>{row.unread_count}</span> : null}
                </div>
                <div style={{ marginTop: 5, color: "var(--lv-text-muted)", fontSize: 12 }}>{row.project_code || "Unverified project"} · {row.phone_number || "No phone"}</div>
                <div style={{ marginTop: 4, color: row.human_handoff ? "#92400e" : row.verified_at ? "#166534" : "#64748b", fontSize: 11, fontWeight: 700 }}>{row.human_handoff ? "HUMAN HANDOFF" : row.verified_at ? "VERIFIED" : "UNVERIFIED"}</div>
                <div style={{ marginTop: 4, color: "var(--lv-text-muted)", fontSize: 11 }}>{when(row.last_message_at)}</div>
              </button>
            ))}
          </aside>

          <div className="lv-wa-chat" style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            {!selected ? (
              <div style={{ padding: 28, color: "var(--lv-text-muted)" }}>Select a conversation.</div>
            ) : (
              <>
                <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--lv-border-default)", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div>
                    <strong>{selected.client_name || selected.phone_number || "Client"}</strong>
                    <div style={{ marginTop: 3, fontSize: 12, color: "var(--lv-text-muted)" }}>{selected.project_code || "Project not verified"} · {selected.phone_number}</div>
                  </div>
                  <button className="lv-wa-btn" data-lv-button="secondary" type="button" onClick={() => setHandoff(!selected.human_handoff)} style={{ border: "1px solid #cbd5e1", background: "var(--lv-surface-panel)", color:"var(--lv-text-primary)", borderRadius: 9, padding: "8px 11px", cursor: "pointer", fontWeight: 700, fontSize: 12 }}>
                    {selected.human_handoff ? "Return to Bot" : "Take Over Conversation"}
                  </button>
                  <button type="button" className="lv-wa-control" disabled={readBusy||!messages.some(m=>m.direction==="inbound"&&m.sent_at)} onClick={()=>void markRead()}>Mark read</button>
                </div>

                <div className="lv-wa-filter-row" style={{margin:"0 14px 10px"}}>
                  <label>Assigned employee <select disabled={accountRole!=="admin"||settingsBusy} value={selected.assigned_employee_id||""} onChange={e=>void saveConversationSettings({assignedEmployeeId:e.target.value||null})}><option value="">Unassigned</option>{assignees.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
                  <label>Auto-reply language <select disabled={settingsBusy} value={selected.reply_language||"auto"} onChange={e=>void saveConversationSettings({replyLanguage:e.target.value})}><option value="auto">Automatic</option><option value="en">English</option><option value="bn">বাংলা</option></select></label>
                  <label><input type="checkbox" checked={selected.auto_reply_enabled!==false} disabled={settingsBusy} onChange={e=>void saveConversationSettings({autoReplyEnabled:e.target.checked})}/> Allow automatic replies for this conversation</label>
                  <small>Assignment is an internal responsibility label, not a new access permission. Project notification opt-in stays in the project record.</small>
                </div>
                <div className="lv-wa-messages" style={{ flex: 1, padding: 18, background: "var(--lv-surface-muted)", overflowY: "auto", maxHeight: 500 }}>
                  {!messages.length ? <div style={{ color: "var(--lv-text-muted)" }}>No messages yet.</div> : messages.map((message) => (
                    <div key={message.id} style={{ display: "flex", justifyContent: message.direction === "outbound" ? "flex-end" : "flex-start", marginBottom: 10 }}>
                      <div className={`lv-wa-bubble ${message.direction === "outbound" ? "is-outbound" : "is-inbound"}`} style={{ maxWidth: "78%", borderRadius: 13, padding: "10px 12px", background: message.direction === "outbound" ? "var(--lv-wa-outbound)" : "var(--lv-surface-panel)", border: "1px solid var(--lv-border-default)", color: "var(--lv-text-strong)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                        <div>{message.body || `[${message.message_type || "message"}]`}</div>
                        <div style={{ marginTop: 5, fontSize: 10, color: "var(--lv-text-muted)", textAlign: "right" }}>{when(message.sent_at)}{message.direction==="outbound"&&message.delivery_status?" · "+message.delivery_status:""}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <details style={{margin:"10px 14px"}}><summary>Recent outgoing delivery history ({deliveryHistory.length})</summary>{historyError&&<p role="alert">{historyError}</p>}{deliveryHistory.map(item=><div key={item.id} style={{padding:"7px 0",borderBottom:"1px solid var(--lv-border-default)",fontSize:12}}><strong>{item.status==="sent"?"Recorded sent":item.status==="review"?"Review required":item.status}</strong> · {item.source} · {when(item.sent_at||item.created_at)} · {item.attempt_count} attempts{item.last_error&&<div>{item.last_error}</div>}</div>)}<small>Recorded sent is not proof of recipient delivery or read.</small></details>
                <div style={{padding:"0 14px"}}><label>Quick reply (draft only) <select value="" onChange={e=>{if(e.target.value)setReply(e.target.value);}} disabled={sending}><option value="">Choose a draft</option><option value="Thank you for contacting LAND VIEW. Our team will review your request.">Acknowledgement · English</option><option value="LAND VIEW-এ যোগাযোগ করার জন্য ধন্যবাদ। আমাদের টিম আপনার অনুরোধটি পর্যালোচনা করবে।">Acknowledgement · বাংলা</option><option value="Please share your File ID so that we can check your project.">Request File ID · English</option><option value="অনুগ্রহ করে আপনার ফাইল আইডি জানান, যাতে আমরা প্রকল্পের তথ্য যাচাই করতে পারি।">Request File ID · বাংলা</option></select></label></div>
                {replyNotice&&<p role="status" style={{padding:"0 14px"}}>{replyNotice}</p>}
                {!selected.human_handoff&&<p style={{padding:"0 14px",color:"var(--lv-text-muted)"}}>Take over this conversation before writing a manual reply.</p>}
                <div className="lv-wa-composer" style={{ padding: 14, borderTop: "1px solid var(--lv-border-default)", display: "flex", gap: 10, alignItems: "flex-end" }}>
                  <textarea disabled={sending} className="lv-wa-field lv-wa-reply" aria-label="Reply to selected WhatsApp conversation" value={reply} onChange={(event) => setReply(event.target.value)} placeholder={siteState?.sendingPaused!==false?"Draft only — sending disabled during maintenance":"Reply to this client on WhatsApp…"} rows={3} maxLength={4000} style={{ flex: 1, resize: "vertical", minHeight: 70, border: "1px solid #cbd5e1", borderRadius: 10, padding: 11, font: "inherit" }} />
                  <button className="lv-wa-btn lv-wa-send" data-lv-button="primary" type="button" onClick={sendReply} disabled={sending || !reply.trim() || siteState?.sendingPaused !== false||automation?.paused!==false||!selected.human_handoff} style={{ border: 0, background: "#0f172a", color: "#fff", borderRadius: 10, padding: "11px 16px", fontWeight: 800, cursor: "pointer", opacity: sending || !reply.trim() ? .55 : 1 }}>
                    {siteState?.sendingPaused!==false?"Paused":sending?"Sending…":"Send"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>}
    </div>
  );
}
