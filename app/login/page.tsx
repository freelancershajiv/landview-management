"use client";

import { FormEvent, KeyboardEvent, useEffect, useMemo, useState } from "react";
import {ExecutiveArchitecture} from "@/components/executive-identity";
import { clearStoredSession, saveSessionCache } from "@/lib/api";
import { refreshBrowserSession, withStaffSessionLock } from "@/lib/staff-session-client";

type PortalType = "admin" | "employee" | "client";
const PORTAL_KEY = "land_view_portal_type";

const portals = [
  { id:"employee" as PortalType, label:"Employee", short:"E", eyebrow:"EMPLOYEE / ADMIN ACCESS", description:"Employees sign in with Employee ID. Administrators use the same login with the correct Admin ID and password.", identifier:"EMPLOYEE / ADMIN ID", placeholder:"EMP-0001 or admin username" },
  { id:"client" as PortalType, label:"Client", short:"C", eyebrow:"CLIENT PORTAL", description:"Sign in with your LAND VIEW project ID and the mobile number registered with that project.", identifier:"PROJECT ID", placeholder:"LV-1" },
];

function normalizeRole(value: unknown){ return String(value || "").trim().toLowerCase(); }
function portalForRole(role:string):PortalType|null{
  if(["admin","manager"].includes(role)) return "admin";
  if(role === "employee") return "employee";
  if(role === "client") return "client";
  return null;
}
function roleMatchesPortal(role:string, portal:PortalType){ return portalForRole(role) === portal; }
function portalPath(portal:PortalType){ return portal === "admin" ? "/admin" : portal === "employee" ? "/employee" : "/client"; }

async function fastStaffLogin(userId:string,password:string,rememberDevice:boolean){
  const response = await fetch("/api/d1", {
    method:"POST", headers:{"Content-Type":"application/json"}, cache:"no-store", credentials:"same-origin",
    body:JSON.stringify({action:"signIn",userId,password,rememberDevice}),
  });
  let json:any;
  try { json = await response.json(); } catch { throw new Error("The login service returned an invalid response."); }
  if(!response.ok || !json?.success) throw new Error(String(json?.error || json?.message || "Sign in failed."));
  return json;
}

async function clientLogin(projectId:string,mobile:string){
  const response = await fetch("/api/d1", {
    method:"POST", headers:{"Content-Type":"application/json"}, cache:"no-store", credentials:"same-origin",
    body:JSON.stringify({action:"clientLogin",projectId,mobile}),
  });
  let json:any;
  try { json=await response.json(); } catch { throw new Error("The client login service returned an invalid response."); }
  if(!response.ok || !json?.success) throw new Error(String(json?.error || "Project ID or mobile number did not match our records."));
  return json;
}

export default function LoginPage(){
  const [portal,setPortal] = useState<PortalType>("employee");
  const [userId,setUserId] = useState("");
  const [password,setPassword] = useState("");
  const [clientMobile,setClientMobile] = useState("");
  const [showPassword,setShowPassword] = useState(false);
  const [capsLock,setCapsLock] = useState(false);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");
  const rememberDevice = true;

  useEffect(()=>{
    let cancelled = false;

    async function restoreExistingSession(){
      try{
        const response = await refreshBrowserSession();
        const json = await response.json().catch(()=>null);
        if(cancelled || !response.ok || !json?.success || !json?.data?.authenticated || !json?.data?.user) return;

        const role = normalizeRole(json.data.user?.role || json.data.user?.Role);
        const activePortal = portalForRole(role);
        if(!activePortal) return;

        saveSessionCache({authenticated:true,user:json.data.user});
        try{ localStorage.setItem(PORTAL_KEY,activePortal); }catch{}
        const next=new URLSearchParams(window.location.search).get("next");
        const destination=activePortal==="admin"&&next&&/^\/(admin|projectmanagement)(?:\/|\?|$)/.test(next)&&!next.includes("\\")?next:portalPath(activePortal);
        window.location.replace(destination);
      }catch{
        // No active session (or a transient refresh failure): keep the normal login form available.
      }
    }

    try{
      const stored = localStorage.getItem(PORTAL_KEY) as PortalType | null;
      if(stored === "employee" || stored === "client") setPortal(stored);
    }catch{}
    void restoreExistingSession();

    return ()=>{ cancelled = true; };
  },[]);

  const selected = useMemo(()=>portals.find(p=>p.id===portal) || portals[0],[portal]);

  function choosePortal(next:PortalType){
    if(loading) return;
    setPortal(next); setUserId(""); setPassword(""); setClientMobile(""); setError(""); setCapsLock(false);
    try{ localStorage.setItem(PORTAL_KEY,next); }catch{}
  }

  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault(); if(loading) return;
    let id = userId.trim();
    if(portal === "client") id = id.toUpperCase();
    if(portal === "client"){
      if(!id || !clientMobile.trim()){ setError("Enter your Project ID and registered mobile number to continue."); return; }
    } else if(!id || !password){ setError(`Enter your ${selected.identifier.toLowerCase()} and password to continue.`); return; }

    setLoading(true); setError(""); clearStoredSession();
    try{
      const result = await withStaffSessionLock(()=>portal === "client" ? clientLogin(id,clientMobile.trim()) : fastStaffLogin(id,password,rememberDevice));
      const role = normalizeRole(result?.user?.role || result?.user?.Role);
      const rolePortal = portalForRole(role);
      if(portal === "employee" && rolePortal === "admin"){
        saveSessionCache({authenticated:true,user:result.user});
        try{ localStorage.setItem(PORTAL_KEY,"employee"); }catch{}
        window.location.replace("/admin");
        return;
      }
      if(!roleMatchesPortal(role,portal)){
        throw new Error(rolePortal === "client" ? "This account belongs to the Client portal." : "This account cannot access this portal.");
      }
      saveSessionCache({authenticated:true,user:result.user});
      try{ localStorage.setItem(PORTAL_KEY,portal); }catch{}
      window.location.replace(portalPath(portal));
    }catch(err:any){ clearStoredSession(); setError(err?.message || "Sign in failed. Check your credentials and try again."); }
    finally{ setLoading(false); }
  }

  function keyState(e:KeyboardEvent<HTMLInputElement>){ setCapsLock(Boolean(e.getModifierState?.("CapsLock"))); }

  return <main className="lv-login" data-portal={portal}>
    <style>{`
      *{box-sizing:border-box}.lv-login{min-height:100vh;background:var(--theme-bg-_0c0d0f, #0c0d0f);color:var(--theme-ink-_f4f4f4, #f4f4f4);font-family:Arial,Helvetica,sans-serif;display:grid;grid-template-rows:auto 1fr auto}.lv-login .lv-head{height:76px;border-bottom:1px solid var(--theme-line-_26282b, #26282b);background:var(--theme-bg-_0e1012, #0e1012);display:flex;align-items:center}.lv-login .lv-headin,.lv-login .lv-main{width:min(1220px,calc(100% - 44px));margin:auto}.lv-login .lv-headin{display:flex;justify-content:space-between;align-items:center}.lv-login .brand{display:flex;gap:12px;align-items:center;background:none;border:0;color:var(--lv-text-on-chrome);cursor:pointer;text-align:left}.lv-login .brand img{width:43px;height:43px;object-fit:contain}.lv-login .brand strong{display:block;font-size:14px;letter-spacing:.12em}.lv-login .brand span{display:block;color:var(--theme-ink-_7e858c, #7e858c);font-size:11px;letter-spacing:.15em;margin-top:3px}.lv-login .meta{display:flex;gap:18px;color:var(--theme-ink-_777f86, #777f86);font-size:11px;font-weight:900;letter-spacing:.1em}.lv-login .green{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--lv-success-solid);margin-right:6px}.lv-login .lv-main{padding:50px 0 58px;display:grid;grid-template-columns:minmax(0,1.08fr) minmax(390px,.78fr);gap:68px;align-items:center}.lv-login .kicker{display:inline-flex;align-items:center;gap:8px;color:var(--lv-brand-text);font-size:11px;font-weight:900;letter-spacing:.18em}.lv-login .kicker:before{content:"";width:24px;height:1px;background:var(--lv-brand-primary)}.lv-login .copy h1{font-size:clamp(42px,5vw,70px);line-height:.95;letter-spacing:-.055em;margin:17px 0 20px}.lv-login .copy h1 span{color:var(--lv-brand-text)}.lv-login .copy>p{max-width:640px;color:var(--theme-ink-_92989f, #92989f);font-size:14px;line-height:1.75}.lv-login .info{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:30px;max-width:700px}.lv-login .info div{border:1px solid var(--theme-line-_292d31, #292d31);background:var(--theme-bg-_121416, #121416);border-radius:11px;padding:15px}.lv-login .info small{display:block;color:var(--theme-ink-_687078, #687078);font-size:11px;font-weight:900;letter-spacing:.1em}.lv-login .info strong{display:block;margin-top:8px;font-size:11px}.lv-login .summary{margin-top:25px;border-left:2px solid var(--lv-brand-primary);padding:16px 18px;background:linear-gradient(90deg,var(--lv-brand-soft),transparent);max-width:700px}.lv-login .summary small{color:var(--lv-brand-text);font-size:11px;font-weight:900;letter-spacing:.12em}.lv-login .summary strong{display:block;margin-top:6px;font-size:14px}.lv-login .summary p{margin:6px 0 0;color:var(--theme-ink-_828990, #828990);font-size:11px;line-height:1.5}.lv-login .card{border:1px solid var(--theme-line-_2c3034, #2c3034);background:var(--theme-bg-_151719, #151719);border-radius:15px;overflow:hidden;box-shadow:0 24px 70px var(--theme-shadow-rgba_0_0_0__35_, rgba(0,0,0,.35))}.lv-login .cardhead{padding:21px 22px 17px;border-bottom:1px solid var(--theme-line-_292d31, #292d31);display:flex;justify-content:space-between;align-items:center}.lv-login .cardhead small{display:block;color:var(--theme-ink-_727a81, #727a81);font-size:11px;font-weight:900;letter-spacing:.13em}.lv-login .cardhead h2{font-size:19px;margin:6px 0 0}.lv-login .session{font-size:11px;color:var(--theme-ink-_7e858c, #7e858c)}.lv-login .session.active{color:var(--lv-success)}.lv-login .tabs{display:grid;grid-template-columns:repeat(2,1fr);gap:7px;padding:14px 14px 0}.lv-login .tab{min-height:68px;border:1px solid var(--theme-line-_2d3135, #2d3135);border-radius:9px;background:var(--theme-bg-_101214, #101214);color:var(--theme-ink-_92999f, #92999f);display:grid;place-items:center;align-content:center;gap:6px;cursor:pointer}.lv-login .tab.active{border-color:var(--lv-brand-primary);background:var(--lv-brand-soft);color:var(--lv-text-on-chrome)}.lv-login .tab b{display:grid;place-items:center;width:26px;height:26px;border-radius:7px;background:var(--theme-bg-_25292d, #25292d);font-size:11px}.lv-login .tab.active b{background:var(--lv-brand-primary)}.lv-login .tab span{font-size:11px;font-weight:900}.lv-login .form{padding:18px 22px 23px}.lv-login .error{display:grid;grid-template-columns:28px 1fr;gap:9px;padding:11px;margin-bottom:13px;border:1px solid var(--lv-danger);border-radius:8px;background:var(--lv-danger-soft)}.lv-login .error i{width:27px;height:27px;display:grid;place-items:center;border-radius:50%;background:var(--lv-danger-solid);font-style:normal;font-weight:900}.lv-login .error strong{font-size:11px}.lv-login .error p{margin:3px 0 0;color:var(--lv-danger);font-size:11px;line-height:1.4}.lv-login .pinbtn{width:100%;height:43px;border:1px solid var(--theme-line-_33513d, #33513d);border-radius:8px;background:var(--theme-bg-_15211a, #15211a);color:var(--lv-success);font-size:11px;font-weight:900;letter-spacing:.09em;cursor:pointer}.lv-login .trust{text-align:center;color:var(--lv-success);font-size:11px;margin:7px 0 12px}.lv-login .field{display:block;margin-top:13px}.lv-login .fieldrow{display:flex;justify-content:space-between;margin-bottom:7px}.lv-login .fieldrow span{color:var(--theme-ink-_899097, #899097);font-size:11px;font-weight:900;letter-spacing:.11em}.lv-login .caps{color:var(--theme-ink-_d8ad68, #d8ad68)!important}.lv-login .wrap{position:relative}.lv-login .field input{width:100%;height:49px;border:1px solid var(--theme-line-_303438, #303438);border-radius:8px;background:var(--theme-bg-_0d0f11, #0d0f11);color:var(--lv-text-on-chrome);padding:0 13px;outline:none}.lv-login .field input:focus{border-color:var(--lv-brand-primary);box-shadow:0 0 0 3px var(--lv-brand-ring)}.lv-login .password{padding-right:62px!important}.lv-login .show{position:absolute;right:7px;top:50%;transform:translateY(-50%);height:33px;border:0;border-radius:6px;background:var(--theme-bg-_1b1e21, #1b1e21);color:var(--theme-ink-_9ba1a7, #9ba1a7);font-size:11px;font-weight:900;cursor:pointer}.lv-login .remember{display:flex;gap:10px;align-items:flex-start;margin-top:15px;padding:11px 12px;border:1px solid var(--theme-line-_2d3338, #2d3338);border-radius:8px;background:var(--theme-bg-_101316, #101316);color:var(--theme-ink-_dce1e4, #dce1e4);cursor:pointer}.lv-login .remember input{width:16px;height:16px;margin:1px 0 0;accent-color:var(--lv-brand-primary)}.lv-login .remember span{display:block;min-width:0}.lv-login .remember strong{display:block;font-size:11px}.lv-login .remember small{display:block;margin-top:3px;color:var(--theme-ink-_7f8991, #7f8991);font-size:11px;line-height:1.4}.lv-login .submit{width:100%;height:51px;margin-top:17px;border:0;border-radius:8px;background:var(--lv-brand-primary);color:var(--lv-text-on-chrome);display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:11px;font-weight:900;letter-spacing:.09em;cursor:pointer}.lv-login .submit:disabled{opacity:.55}.lv-login .note{text-align:center;color:var(--theme-ink-_687078, #687078);font-size:11px;margin-top:12px}.lv-login .pinpanel{padding:23px}.lv-login .pintitle{text-align:center}.lv-login .pintitle small{color:var(--theme-ink-_747c83, #747c83);font-size:11px;font-weight:900;letter-spacing:.12em}.lv-login .pintitle h2{margin:7px 0 14px}.lv-login .pinfield{width:100%;height:61px;border:1px solid var(--theme-line-_34383c, #34383c);border-radius:9px;background:var(--theme-bg-_0c0e10, #0c0e10);color:var(--lv-text-on-chrome);text-align:center;font-size:24px;font-weight:900;letter-spacing:.45em;padding-left:.45em;outline:none}.lv-login .pinfield:focus{border-color:var(--lv-brand-primary);box-shadow:0 0 0 3px var(--lv-brand-ring)}.lv-login .pinhelp{text-align:center;color:var(--theme-ink-_777e85, #777e85);font-size:11px;margin:10px 0 14px}.lv-login .switch{width:100%;height:41px;border:1px solid var(--theme-line-_303438, #303438);border-radius:8px;background:var(--theme-bg-_111315, #111315);color:var(--theme-ink-_c5c9cc, #c5c9cc);font-size:11px;font-weight:900;cursor:pointer}.lv-login .footer{height:54px;border-top:1px solid var(--theme-line-_24272a, #24272a);display:flex;align-items:center;justify-content:center;color:var(--theme-ink-_626970, #626970);font-size:11px;letter-spacing:.08em}@media(max-width:900px){.lv-login .lv-main{grid-template-columns:1fr;gap:34px}.lv-login .meta{display:none}.lv-login .card{max-width:560px}.lv-login .info{max-width:560px}}@media(max-width:600px){.lv-login .lv-headin,.lv-login .lv-main{width:calc(100% - 28px)}.lv-login .lv-main{padding:28px 0 40px}.lv-login .copy h1{font-size:38px}.lv-login .copy>p{font-size:12px}.lv-login .info{grid-template-columns:1fr}.lv-login .tabs{gap:5px;padding:11px 11px 0}.lv-login .form,.lv-login .pinpanel{padding:16px 17px 20px}.lv-login .cardhead{padding:18px 17px 15px}}
    `}</style>
    <style>{`
    @media screen {
      .lv-login.lv-login{--ex-bg:#f5f5f1;--ex-panel:#fff;--ex-ink:#202d27;--ex-muted:#58665d;--ex-line:#dfe5df;--ex-soft:#edf2ec;background:var(--ex-bg)!important;color:var(--ex-ink)!important;font-family:"Segoe UI",Arial,sans-serif}
      html[data-theme="dark"] .lv-login.lv-login{--ex-bg:#111a16;--ex-panel:#19251f;--ex-ink:#e8ede8;--ex-muted:#a1b0a6;--ex-line:#3a4c40;--ex-soft:#24372d}
      .lv-login .lv-head{background:#182d25!important;border-color:#32483c!important}
      .lv-login .brand img{background:#f5f6f1;padding:4px;border-radius:8px}
      .lv-login .brand :is(strong,span),.lv-login .meta{color:#d5e0d9!important}
      .lv-login .lv-main{gap:clamp(28px,5vw,68px)}
      .lv-login .copy{position:relative;overflow:hidden;border-radius:12px;padding:32px;background:#182d25!important;color:#f5f5f1!important;min-height:420px}
      .lv-login .copy .p8-architecture{position:absolute;right:-40px;top:12px;width:82%;height:65%;color:#c6ae84;opacity:.20;pointer-events:none}
      .lv-login .copy>*:not(svg){position:relative}
      .lv-login .copy h1,.lv-login .copy h1 span{font-family:Georgia,"Times New Roman",serif!important;font-weight:400!important;font-size:clamp(38px,4.5vw,66px)!important;line-height:1.08;letter-spacing:-.04em;color:#f5f5f1!important}
      .lv-login .copy .kicker{color:#dec294!important;font-size:10px}
      .lv-login .copy>p,.lv-login .summary p{color:#c6d4c9!important}
      .lv-login .copy .info div,.lv-login .copy .summary{background:rgba(255,255,255,.045)!important;border-color:rgba(255,255,255,.15)!important}
      .lv-login .copy .info small,.lv-login .copy .summary small{color:#dec294!important}
      .lv-login .copy .info strong,.lv-login .copy .summary strong{color:#f5f5f1!important}
      .lv-login .card{background:var(--ex-panel)!important;border-color:var(--ex-line)!important;box-shadow:0 8px 40px #142f2210!important;border-radius:12px!important;color:var(--ex-ink)!important}
      .lv-login .cardhead{border-color:var(--ex-line)!important}
      .lv-login .cardhead h2{font-family:Georgia,serif!important;font-size:25px!important;font-weight:400!important;color:var(--ex-ink)!important}
      .lv-login .cardhead small,.lv-login .session,.lv-login .fieldrow span,.lv-login .note,.lv-login .remember small{color:var(--ex-muted)!important}
      .lv-login .tab,.lv-login .field input,.lv-login .remember{background:var(--ex-soft)!important;border-color:var(--ex-line)!important;color:var(--ex-ink)!important}
      .lv-login .tab.active{border-color:#235641!important;box-shadow:inset 0 0 0 1px #235641!important}
      .lv-login .tab b{background:var(--ex-line)!important;color:var(--ex-ink)!important}
      .lv-login .tab.active b,.lv-login .submit{background:#235641!important;color:white!important}
      .lv-login .show{background:var(--ex-line)!important;color:var(--ex-ink)!important}
      .lv-login .footer{border-color:var(--ex-line)!important;color:var(--ex-muted)!important}
      @media(max-width:900px){.lv-login .lv-main{gap:20px}.lv-login .copy{min-height:0;padding:24px}.lv-login .card{max-width:none}}
      @media(max-width:600px){.lv-login .copy{padding:20px}.lv-login .info{display:none}.lv-login .copy .summary{margin-top:12px}.lv-login .field input{font-size:16px!important}}
    }
    `}</style>

    <header className="lv-head"><div className="lv-headin">
      <button className="brand" type="button" onClick={()=>window.location.assign("https://landview.com.bd")}><img src="/land-view-logo.svg" alt="LAND VIEW"/><div><strong>LAND VIEW</strong><span>ARCHITECTS & ENGINEERS</span></div></button>
      <div className="meta"><span><i className="green"/>SYSTEM ONLINE</span><span>SECURE ROLE-BASED ACCESS</span></div>
    </div></header>

    <section className="lv-main">
      <div className="copy"><ExecutiveArchitecture/><span className="kicker">LAND VIEW ERP · EXECUTIVE EDITION</span><h1>Designed for<br/><span>excellence.</span></h1><p>A single controlled gateway for management, employees and clients. Clients now enter with their Project ID and registered mobile number.</p>
        <div className="info"><div><small>CLIENT ACCESS</small><strong>Project ID + mobile</strong></div><div><small>PROJECT STATUS</small><strong>Project updates</strong></div><div><small>FINANCE</small><strong>Bill, paid and due</strong></div></div>
        <div className="summary"><small>{selected.eyebrow}</small><strong>{selected.label}</strong><p>{selected.description}</p></div>
      </div>

      <section className="card">
          <div className="cardhead"><div><small>SECURE LOGIN</small><h2>Sign in to LAND VIEW</h2></div><span className="session">READY</span></div>
          <div className="tabs">{portals.map(p=><button key={p.id} aria-pressed={portal===p.id} className={`tab ${portal===p.id?"active":""}`} type="button" onClick={()=>choosePortal(p.id)} disabled={loading}><b>{p.short}</b><span>{p.label}</span></button>)}</div>
          <form className="form" onSubmit={submit}>{error&&<div className="error"><i>!</i><div><strong>Sign in failed</strong><p>{error}</p></div></div>}
            <label className="field"><span className="fieldrow"><span>{selected.identifier}</span></span><span className="wrap"><input value={userId} onChange={e=>{setUserId((portal==="employee"||portal==="client")?e.target.value.toUpperCase():e.target.value);setError("");}} placeholder={selected.placeholder} autoComplete="username" disabled={loading} autoFocus/></span></label>
            {portal === "client" ? <label className="field"><span className="fieldrow"><span>REGISTERED MOBILE NUMBER</span></span><span className="wrap"><input value={clientMobile} onChange={e=>{setClientMobile(e.target.value);setError("");}} placeholder="01XXXXXXXXX" inputMode="tel" autoComplete="tel" disabled={loading}/></span></label> : <label className="field"><span className="fieldrow"><span>PASSWORD</span>{capsLock&&<span className="caps">CAPS LOCK IS ON</span>}</span><span className="wrap"><input className="password" type={showPassword?"text":"password"} value={password} onChange={e=>{setPassword(e.target.value);setError("");}} onKeyDown={keyState} onKeyUp={keyState} placeholder="Enter your password" autoComplete="current-password" disabled={loading}/><button className="show" type="button" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword?"HIDE":"SHOW"}</button></span></label>}
            {portal !== "client" && <div className="remember"><span><strong>Stay signed in</strong><small>Staff sessions renew automatically on this browser. Sign out on shared devices.</small></span></div>}
            <button className="submit" type="submit" disabled={loading}><span>{loading?"AUTHENTICATING…":`CONTINUE TO ${selected.label.toUpperCase()}`}</span><span>→</span></button><div className="note">{portal==="client"?"Access is limited to the project that matches both details.":"Your account role is verified before workspace access is granted."}</div>
          </form>
      </section>
    </section>

    <footer className="footer">LAND VIEW · ARCHITECTS & ENGINEERS · SECURE ERP ACCESS</footer>
  </main>;
}