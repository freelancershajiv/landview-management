"use client";

import { useRef, useState } from "react";
import styles from "./desk.module.css";

const tasks = [
  ["Trace a billing bug","Trace the due bill allocation logic. Identify likely causes of double counting and suggest a minimal fix."],
  ["Review D1 queries","Review project management D1 queries for unnecessary reads. Include a read-only diagnostic."],
  ["Draft a patch","Provide a minimal unified diff with repository-relative paths and a regression test for the following issue. "],
  ["Write tests","Write regression tests for invoice discounts, partial payments and duplicate payment retries."],
];

export default function CodeDesk() {
  const key = useRef<HTMLInputElement>(null);
  const [question,setQuestion] = useState("");
  const [answer,setAnswer] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  async function ask() {
    if (busy) return;
    setBusy(true); setAnswer(""); setError("");
    try {
      const res = await fetch("/api/admin/ai", {
        method:"POST", redirect:"error", cache:"no-store",
        headers:{"Content-Type":"application/json","X-Landview-Pair":key.current?.value.trim() || ""},
        body:JSON.stringify({question}),
      });
      const result = await res.json();
      if (res.ok) setAnswer(result.answer);
      else setError(result.answer || "Check your session and retry.");
    } catch { setError("Check your connection and admin session."); }
    finally { setBusy(false); }
  }
  function save() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([answer],{type:"text/plain"}));
    link.download = "land-view-review.txt";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  return <section className={styles.desk}>
    <small>LAND VIEW / ADMIN ONLY</small>
    <h1>AI code desk</h1>
    <p>Review a snapshot of the public repository with your office PC. Each request starts fresh.</p>
    <details><summary>Connect the office PC</summary>
      <p>Start the Windows bridge and Cloudflare Tunnel. Enter the temporary key shown in the PC console. Restarting the bridge rotates the key.</p>
      <p>Requests travel through the ERP server and Cloudflare. Keep secrets and client records out of prompts. The model cannot change files, deploy or query live accounts.</p>
    </details>
    <label>PC pairing key<input type="password" ref={key} autoComplete="off" maxLength={64} placeholder="From the Windows bridge" /></label>
    <div className={styles.tasks}>{tasks.map(([label,prompt])=>
      <button key={label} disabled={busy} onClick={()=>setQuestion(prompt)}>{label}</button>)}</div>
    <label>Describe the issue or paste a redacted snippet
      <textarea rows={7} value={question} disabled={busy} maxLength={7000} spellCheck={false}
        onChange={e=>setQuestion(e.target.value)} placeholder="Include a filename or function for better matches."/>
    </label>
    <div className={styles.actions}>
      <button disabled={busy || !question.trim()} onClick={ask}>{busy?"Waiting for PC…":"Ask office PC"}</button>
      <button disabled={busy} onClick={()=>{if(key.current) key.current.value=""; setAnswer("");setQuestion("");setError("");}}>Clear session</button>
    </div>
    <p role="status">{error}</p>
    {answer && <article><h2>Suggested changes</h2><p>Verify the source references and test before applying.</p>
      <button onClick={save}>Save review</button><pre>{answer}</pre></article>}
  </section>;
}
