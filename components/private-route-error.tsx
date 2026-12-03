"use client";
export default function PrivateRouteError({reset}:{error:Error & {digest?:string};reset:()=>void}) {
  return <section role="alert" style={{padding:"clamp(16px,4vw,32px)",margin:16,border:"1px solid var(--lv-border-default)",borderRadius:12,background:"var(--lv-surface-panel)",color:"var(--lv-text-primary)"}}>
    <h2 style={{fontSize:18,margin:"0 0 8px"}}>This page could not load</h2>
    <p style={{color:"var(--lv-text-muted)",lineHeight:1.6}}>Try loading this page again. If you were submitting a payment or editing a record, check its status before submitting again.</p>
    <button type="button" data-lv-button="primary" onClick={reset} style={{minHeight:44,padding:"8px 18px",borderRadius:8,border:0,background:"var(--lv-brand-primary)",color:"#fff",cursor:"pointer"}}>Retry page</button>
  </section>;
}
