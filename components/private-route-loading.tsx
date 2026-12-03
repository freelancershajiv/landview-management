export default function PrivateRouteLoading() {
  return <section role="status" aria-live="polite" aria-busy="true" style={{padding:"clamp(16px,4vw,32px)",background:"var(--lv-surface-panel)",color:"var(--lv-text-primary)",border:"1px solid var(--lv-border-default)",borderRadius:12,margin:16}}>
    <h2 style={{margin:"0 0 8px",fontSize:18}}>Loading workspace…</h2>
    <p style={{margin:0,color:"var(--lv-text-muted)"}}>Retrieving the latest information.</p>
    <div aria-hidden="true" style={{display:"grid",gap:12,marginTop:20}}>{[0,1,2].map(i=><div key={i} style={{height:16,width:[ "86%","64%","75%" ][i],borderRadius:6,background:"var(--lv-surface-subtle)"}}/>)}</div>
  </section>;
}
