"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";

type WhatsAppStatus = {
  employeeId?: string;
  connection?: string;
  paired?: boolean;
  qrAvailable?: boolean;
  qrDataUrl?: string | null;
  phoneNumber?: string | null;
  lastError?: string | null;
  sharedWithAdmin?: boolean;
  siteVisitSenderError?: string;
  senderType?: string | null;
  temporary?: boolean;
  retryAfterMs?: number;
  sendingPaused?: boolean;
  qrExpiresAt?: string | null;
  resetRequestId?: string | null;
  resetStage?: string | null;
  resetStartedAt?: string | null;
  resetFinishedAt?: string | null;
};

function phoneText(value: unknown) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  return `+${digits}`;
}

export default function EmployeeWhatsAppConnect({ employeeId }: { employeeId?: string } = {}) {
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const [clock, setClock] = useState(Date.now());
  const [statusUnverified,setStatusUnverified]=useState(false);
  const statusUrl = employeeId ? "/api/employee-whatsapp?employeeId="+encodeURIComponent(employeeId) : "/api/employee-whatsapp";
  const requestInFlight = useRef<AbortController | null>(null);
  const resetInFlight = useRef(false);
  const statusGeneration = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (requestInFlight.current || resetInFlight.current) return;
    const generation = statusGeneration.current;
    const controller = new AbortController();
    requestInFlight.current = controller;
    if (!silent) setLoading(true);
    if (!silent) setError("");
    try {
      const result = await fetch(statusUrl, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
      const json = await result.json().catch(() => null);
      if (!result.ok || !json?.success) throw new Error(String(json?.error || "Could not load WhatsApp status."));
      if (generation === statusGeneration.current) {
        setStatus(json.data || {});
        setStatusUnverified(false);
        setError("");
      }
    } catch (e: unknown) {
      if (!controller.signal.aborted && generation === statusGeneration.current) { setStatusUnverified(true); setError(e instanceof Error ? e.message : "Could not load WhatsApp status."); }
    } finally {
      if (requestInFlight.current === controller) {
        requestInFlight.current = null;
        if (!silent) setLoading(false);
      }
    }
  }, [statusUrl]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    const onVisible = () => { if (document.visibilityState === "visible") void load(true); };
    document.addEventListener("visibilitychange",onVisible);
    const clockTimer=window.setInterval(()=>setClock(Date.now()),1000);
    return () => { window.clearTimeout(timer); window.clearInterval(clockTimer); document.removeEventListener("visibilitychange",onVisible); requestInFlight.current?.abort(); requestInFlight.current=null; statusGeneration.current+=1; };
  }, [load]);

  useEffect(() => {
    let timer: number | undefined;
    let cancelled = false;
    const schedule = () => {
      const serverDelay = Number(status?.retryAfterMs) || 0;
      // Pairing codes rotate quickly; do not miss a fresh QR between 30s polls.
      const delay = status?.paired ? 15_000 : serverDelay > 0 ? Math.max(3_000, Math.min(60_000, serverDelay)) : 3_000;
      timer = window.setTimeout(async () => {
        if (!cancelled && document.visibilityState === "visible") await load(true);
        if (!cancelled) schedule();
      }, delay);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [load, status?.paired, status?.retryAfterMs, status?.connection]);

  async function reset() {
    if (resetInFlight.current || status?.connection==="resetting") return;
    if (!window.confirm("Reset only "+(employeeId||status?.employeeId||"your employee")+" WhatsApp linked device? This removes its saved pairing; use Check Connection first for temporary outages.")) return;
    resetInFlight.current = true;
    statusGeneration.current += 1;
    requestInFlight.current?.abort();
    requestInFlight.current = null;
    setLoading(false);
    setStatus(previous => ({ ...previous, connection: "resetting", paired: false, qrAvailable: false, qrDataUrl: null, lastError: null, retryAfterMs: 0 }));
    setResetting(true);
    setError("");
    try {
      const result = await fetch("/api/employee-whatsapp", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset", employeeId, requestId: crypto.randomUUID() }),
        signal: AbortSignal.timeout(65_000),
      });
      const json = await result.json().catch(() => null);
      if (!result.ok || !json?.success) throw new Error(String(json?.error || "Could not reset WhatsApp connection."));
      setStatus(json.data || {});
      setStatusUnverified(false);
      window.setTimeout(() => void load(true), 1200);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not reset WhatsApp connection.");
      setStatusUnverified(true);
      setStatus(previous => ({ ...previous, connection: "status_unavailable", qrDataUrl:null, qrAvailable:false }));
      window.setTimeout(() => void load(true), 1200);
    } finally {
      resetInFlight.current = false;
      setResetting(false);
    }
  }

  const connection = String(status?.connection || "").toLowerCase();
  const connected = Boolean(status?.paired) && !statusUnverified && !status?.temporary;
  const sharedWithAdmin = Boolean(status?.sharedWithAdmin || status?.senderType === "admin-shared");
  const senderError = String(status?.siteVisitSenderError || "");
  const expires = Date.parse(status?.qrExpiresAt || "");
  const remaining = Number.isFinite(expires) ? Math.max(0,Math.ceil((expires-clock)/1000)) : 0;
  const qr = !statusUnverified && status?.qrAvailable && remaining>0 ? String(status?.qrDataUrl || "") : "";
  const phone = phoneText(status?.phoneNumber);
  // A shared Admin session can retain a previous send/outbox error even while
  // the WhatsApp socket is healthy. Do not present that historical send error
  // as a connection failure when EMP-0002 is currently paired.
  const visibleError = error || senderError || (!connected ? String(status?.lastError || "") : "");

  return <section className="employee-wa-card" aria-label="Employee WhatsApp connection">
    <style>{`
      .employee-wa-card{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:18px;align-items:center;margin:0 0 18px;padding:18px 20px;border:1px solid var(--theme-line-_2d3740,#2d3740);border-radius:15px;background:linear-gradient(145deg,var(--theme-bg-_11171d,#11171d),var(--theme-bg-_0d1217,#0d1217));box-shadow:0 10px 28px rgba(0,0,0,.08)}
      .employee-wa-main{display:grid;gap:7px;min-width:0}.employee-wa-kicker{font-size:8px;font-weight:900;letter-spacing:.15em;color:#6ed59a}.employee-wa-title{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.employee-wa-title h2{margin:0;font-size:16px}.employee-wa-dot{width:8px;height:8px;border-radius:999px;background:#69737d;box-shadow:0 0 0 4px rgba(105,115,125,.12)}.employee-wa-dot.on{background:#42c978;box-shadow:0 0 0 4px rgba(66,201,120,.12)}.employee-wa-copy{margin:0;color:var(--theme-ink-_8f9ba5,#8f9ba5);font-size:10px;line-height:1.55;max-width:780px}.employee-wa-state{font-size:10px;font-weight:800;color:var(--theme-ink-_e9edf0,#e9edf0)}.employee-wa-state strong{color:#6ed59a}.employee-wa-error{margin-top:3px;padding:8px 10px;border:1px solid #6c292e;border-radius:8px;background:#341617;color:#ffaaa5;font-size:9px;line-height:1.45}.employee-wa-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.employee-wa-btn{min-height:36px;padding:0 13px;border:1px solid var(--theme-line-_3b4751,#3b4751);border-radius:8px;background:var(--theme-bg-_171e25,#171e25);color:var(--lv-text-primary,#26323e);font-size:9px;font-weight:900;cursor:pointer}.employee-wa-btn.primary{border-color:#27794a;background:#176a3b;color:#fff}.employee-wa-btn:disabled{opacity:.55;cursor:wait}.employee-wa-qr{grid-column:1/-1;display:grid;grid-template-columns:auto minmax(0,1fr);gap:18px;align-items:center;padding-top:14px;border-top:1px solid var(--theme-line-_27313a,#27313a)}.employee-wa-qr-box{padding:10px;border-radius:12px;background:#fff;line-height:0}.employee-wa-qr-copy{display:grid;gap:7px}.employee-wa-qr-copy strong{font-size:12px}.employee-wa-qr-copy p{margin:0;color:var(--theme-ink-_8f9ba5,#8f9ba5);font-size:10px;line-height:1.55}.employee-wa-qr-copy b{color:#fff}.employee-wa-loading{font-size:10px;color:var(--theme-ink-_8f9ba5,#8f9ba5)}
      @media(max-width:700px){.employee-wa-card{grid-template-columns:1fr;padding:15px}.employee-wa-actions{justify-content:flex-start}.employee-wa-qr{grid-template-columns:1fr}.employee-wa-qr-box{width:max-content;max-width:100%;margin:auto}.employee-wa-qr-copy{text-align:center}}
    `}</style>

    <div className="employee-wa-main">
      {status?.sendingPaused !== false && <div role="status" className="employee-wa-copy"><strong>Sending paused for maintenance.</strong> You can manage connections without sending messages.</div>}
      {employeeId && <span className="employee-wa-state">Account: {employeeId}</span>}
      <span className="employee-wa-kicker">WHATSAPP · SITE VISITS</span>
      <div className="employee-wa-title">
        <span className={`employee-wa-dot${connected && !senderError ? " on" : ""}`} />
        <h2>{senderError ? "Site Visit sending is paused" : sharedWithAdmin ? (connected ? "Admin WhatsApp is connected" : "Admin WhatsApp is not connected") : (connected ? "Your WhatsApp is connected" : "Connect your WhatsApp")}</h2>
      </div>
      <p className="employee-wa-copy">{sharedWithAdmin
        ? "Your employee account shares the LAND VIEW business connection. Your Site Visit group posts require your registered mobile number."
        : "Link the WhatsApp number on your employee record to send your Site Visit updates to the LAND VIEW group."}</p>
      {loading ? <span className="employee-wa-loading">Checking WhatsApp connection…</span> : <span className="employee-wa-state">{connected ? <>{senderError ? "Device linked" : sharedWithAdmin ? "Central connection active" : "Connected"} {phone ? <>as <strong>{phone}</strong></> : null}</> : sharedWithAdmin ? "Switch back to Admin → WhatsApp to reconnect the central session" : connection === "pairing" ? "Waiting for QR scan" : connection === "connecting" || connection === "resetting" ? "Preparing secure connection…" : connection === "logged_out" ? "WhatsApp was disconnected" : connection === "reset_failed" ? "Reset failed — check error before retrying" : connection === "service_waking" || statusUnverified ? "Service temporarily unavailable — check status, do not reset" : connection === "lease_waiting" ? "Another service process owns the device — waiting safely" : connection === "conflict_backoff" ? "Connection conflict — waiting before retry" : "Not connected"}</span>}
      {status?.connection==="resetting" && <span className="employee-wa-copy">Reset progress: {String(status.resetStage||"stopping connection").replaceAll("_"," ")}</span>}
      {visibleError && <div className="employee-wa-error">{visibleError}</div>}
    </div>

    <div className="employee-wa-actions">
      <button type="button" className="employee-wa-btn primary" data-lv-button="success-solid" disabled={loading || resetting} onClick={() => void load()}>{connected ? "CHECK CONNECTION" : sharedWithAdmin ? "CHECK ADMIN WHATSAPP" : "CONNECT WHATSAPP"}</button>
      {!sharedWithAdmin && <button type="button" className="employee-wa-btn" data-lv-button="secondary" disabled={resetting || loading || statusUnverified || !status || status.temporary || ["resetting","service_waking","conflict_backoff","status_unavailable","lease_waiting"].includes(connection)} onClick={() => void reset()}>{resetting || connection === "resetting" ? "RESETTING…" : connected ? "RESET / NEW QR" : "RESET / NEW QR"}</button>}
    </div>

    {!sharedWithAdmin && !connected && qr && <div className="employee-wa-qr">
      <div className="employee-wa-qr-box"><Image src={qr} alt="WhatsApp linked device QR code" width={220} height={220} unoptimized priority /></div>
      <div className="employee-wa-qr-copy">
        <strong>Scan this QR with the employee&apos;s WhatsApp</strong>
        <p>Code refreshes automatically · {remaining}s display remaining</p>
        <p>On the phone open <b>WhatsApp → Linked devices → Link a device</b>, then scan this QR. The employee keeps using WhatsApp normally on the phone.</p>
        <p>This employee has a separate LAND VIEW linked-device session. Another employee cannot use or replace this connection from their login.</p>
      </div>
    </div>}
  </section>;
}
