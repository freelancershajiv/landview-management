"use client";

import { useEffect, useId, useRef, useState } from "react";
import { isSiteVisitPhoto, isSiteVisitOffline, prepareSiteVisitPhoto, siteVisitNetworkError } from "@/lib/site-visit-photo-preparation";

type ProjectRow = { Project_ID?: string; Project_Name?: string; Client_Name?: string; Location?: string; Status?: string };
type EmployeeRow = { Employee_ID?: string; Employee_Name?: string; Designation?: string; Status?: string };

const MAX_TOTAL_PHOTOS = 8;

function fileSummary(files: File[], emptyText: string) {
  if (!files.length) return emptyText;
  if (files.length === 1) return files[0].name;
  return `${files.length} photos selected`;
}

export default function AdminSiteVisitEntry() {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const [uploadStage, setUploadStage] = useState("");
  const [offline, setOffline] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [visitPhotos, setVisitPhotos] = useState<File[]>([]);
  const [problemPhotos, setProblemPhotos] = useState<File[]>([]);
  const visitCameraId = useId();
  const visitGalleryId = useId();
  const problemCameraId = useId();
  const problemGalleryId = useId();
  const totalPhotos = visitPhotos.length + problemPhotos.length;
  const [form, setForm] = useState({
    projectId: "",
    employeeId: "",
    visitDate: new Date(Date.now()+21600000).toISOString().slice(0, 10),
    purpose: "Site Visit",
    problemDetails: "",
    actionRequired: "",
    notes: "",
  });

  async function loadEntryData() {
    setLoading(true);
    setError("");
    try {
      const [projectsResponse, employeesResponse] = await Promise.all([
        fetch("/api/admin/site-visits", { cache: "no-store", credentials: "same-origin" }),
        fetch("/api/admin/site-visits?mode=employees", { cache: "no-store", credentials: "same-origin" }),
      ]);
      const [projectsJson, employeesJson] = await Promise.all([
        projectsResponse.json().catch(() => null),
        employeesResponse.json().catch(() => null),
      ]);
      if (!projectsResponse.ok || !projectsJson?.success) throw new Error(String(projectsJson?.error || "Could not load Site Visit projects."));
      if (!employeesResponse.ok || !employeesJson?.success) throw new Error(String(employeesJson?.error || "Could not load active employees."));
      const projectRows = Array.isArray(projectsJson.data) ? projectsJson.data : [];
      const employeeRows = Array.isArray(employeesJson.data) ? employeesJson.data : [];
      setProjects(projectRows);
      setEmployees(employeeRows);
      setForm((current) => current.projectId || !projectRows[0]?.Project_ID ? current : { ...current, projectId: String(projectRows[0].Project_ID) });
    } catch (e: any) {
      setError(e?.message || "Could not load Site Visit entry data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadEntryData(); }, []);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  function choosePhotos(kind: "visit" | "problem", list: FileList | null) {
    if (submittingRef.current) return;
    const raw = Array.from(list || []);
    const incoming = raw.filter(isSiteVisitPhoto);
    if (!incoming.length) {
      if (raw.length) setError("Choose image files from your camera or gallery.");
      return;
    }
    const available = Math.max(0, MAX_TOTAL_PHOTOS - visitPhotos.length - problemPhotos.length);
    const next = incoming.slice(0, available);
    if (!next.length) {
      setError(`A Site Visit can contain up to ${MAX_TOTAL_PHOTOS} photos in total. Remove a photo before adding another.`);
      return;
    }
    if (kind === "visit") setVisitPhotos((current) => [...current, ...next]);
    else setProblemPhotos((current) => [...current, ...next]);
    setError(incoming.length > available ? `Only ${available} more photo${available === 1 ? "" : "s"} can be added. Maximum ${MAX_TOTAL_PHOTOS} per Site Visit.` : "");
  }

  function removePhoto(kind: "visit" | "problem", index: number) {
    if (submittingRef.current) return;
    if (kind === "visit") setVisitPhotos((current) => current.filter((_, i) => i !== index));
    else setProblemPhotos((current) => current.filter((_, i) => i !== index));
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    let requestStarted = false;
    try {
      if (!form.projectId) throw new Error("Select a project.");
      if (!form.employeeId) throw new Error("Select the employee responsible for this visit.");
      if (isSiteVisitOffline()) throw new Error("You are offline. Reconnect before submitting; your form and photos are preserved.");
      if (visitPhotos.length + problemPhotos.length > MAX_TOTAL_PHOTOS) throw new Error(`Select no more than ${MAX_TOTAL_PHOTOS} photos.`);

      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => body.append(key, value));
      const allFiles = [...visitPhotos.map(file => ({ file, key: "visitPhotos" })), ...problemPhotos.map(file => ({ file, key: "problemPhotos" }))];
      let preparedBytes=0;
      for (const [index, item] of allFiles.entries()) {
        setUploadStage(`Preparing photo ${index + 1} of ${allFiles.length}…`);
        const photo=await prepareSiteVisitPhoto(item.file, 1200);
        preparedBytes+=photo.size;
        if(preparedBytes>4_000_000) throw new Error("Combined photos exceed the 4 MB upload limit. Remove some photos and try again.");
        body.append(item.key, photo);
      }
      if (isSiteVisitOffline()) throw new Error("You are offline. Reconnect before submitting; your form and photos are preserved.");
      setUploadStage("Uploading and saving Site Visit… Do not close this page.");
      requestStarted = true;
      const response = await fetch("/api/admin/site-visits", { method: "POST", body, credentials: "same-origin" });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(String(json?.error || "Could not submit Site Visit."));

      const visitId = String(json?.data?.Visit_ID || "");
      const employeeName = String(json?.data?.Employee_Name || "Management");
      const photoCount = Number(json?.data?.Photo_Count || 0);
      const wa = String(json?.data?.WhatsApp_Publish_Status || "");
      const waReason = String(json?.data?.WhatsApp_Publish_Reason || "");
      const waSender = String(json?.data?.WhatsApp_Sender_Employee_ID || "EMP-0002");
      const whatsappDetail = wa ? ` · WhatsApp (${waSender}): ${wa}${wa !== "sent" && waReason ? ` — ${waReason}` : ""}` : "";
      setNotice(`Site Visit ${visitId} submitted for ${employeeName}${photoCount ? ` · ${photoCount} photo${photoCount === 1 ? "" : "s"}` : ""}${whatsappDetail} · ${json?.data?.WhatsApp_Project_Group?"Project group":"Client"} ${json?.data?.WhatsApp_Client_Status||"unverified"}.`);
      setVisitPhotos([]);
      setProblemPhotos([]);
      setForm((current) => ({ ...current, visitDate: new Date().toISOString().slice(0, 10), purpose: "Site Visit", problemDetails: "", actionRequired: "", notes: "" }));
      window.dispatchEvent(new Event("landview:site-visit-created"));
    } catch (e: unknown) {
      setError(siteVisitNetworkError(e, requestStarted));
    } finally {
      submittingRef.current = false;
      setUploadStage("");
      setSaving(false);
    }
  }

  return <section className="admin-site-entry">
    <style>{`
      .admin-site-entry{display:grid;gap:12px;margin-bottom:16px}.ase-bar{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 17px;border:1px solid var(--theme-line-_303a44,#303a44);border-radius:13px;background:linear-gradient(145deg,var(--theme-bg-_151c23,#151c23),var(--theme-bg-_0d1217,#0d1217))}.ase-bar strong{display:block;font-size:12px}.ase-bar small{display:block;margin-top:4px;color:var(--theme-ink-_83909a,#83909a);font-size:8px;line-height:1.45}.ase-toggle{height:38px;padding:0 14px;border:1px solid #8d282d;border-radius:8px;background:#c9232b;color:#fff;font-size:9px;font-weight:900;cursor:pointer;white-space:nowrap}.ase-form{display:grid;grid-template-columns:1fr 1fr;gap:11px;padding:17px;border:1px solid var(--theme-line-_303a44,#303a44);border-radius:13px;background:var(--theme-bg-_0e141a,#0e141a)}.ase-field{display:grid;gap:6px}.ase-field.wide{grid-column:1/-1}.ase-field span{font-size:8px;font-weight:900;letter-spacing:.08em;color:var(--theme-ink-_84909b,#84909b)}.ase-field select,.ase-field textarea{width:100%;border:1px solid var(--theme-line-_34404a,#34404a);border-radius:8px;background:var(--theme-bg-_0a1015,#0a1015);color:var(--theme-ink-_f1f4f6,#f1f4f6);padding:11px;font-size:10px;outline:none}.ase-field textarea{min-height:92px;resize:vertical}.ase-field select:focus,.ase-field textarea:focus{border-color:#d61f26;box-shadow:0 0 0 3px rgba(214,31,38,.08)}.ase-upload{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:10px}.ase-upload-card{display:grid;gap:6px;min-height:106px;padding:13px;border:1px dashed var(--theme-line-_3b4751,#3b4751);border-radius:9px;background:var(--theme-bg-_0b1116,#0b1116);align-content:center}.ase-upload strong{font-size:9px}.ase-upload small{font-size:8px;color:var(--theme-ink-_77838e,#77838e);line-height:1.45}.ase-upload-actions{display:flex;gap:8px;flex-wrap:wrap}.ase-photo-action{min-height:38px;display:inline-flex;align-items:center;justify-content:center;padding:8px 12px;border:1px solid var(--theme-line-_3b4751,#3b4751);border-radius:8px;color:var(--theme-ink-_f1f4f6,#f1f4f6);background:var(--theme-bg-_17212a,#17212a);font-size:9px;font-weight:900;cursor:pointer;text-align:center}.ase-photo-action.camera{border-color:#a3252b;background:#c9232b;color:#fff}.ase-photo-action:focus-within{outline:2px solid #d61f26;outline-offset:2px}.ase-file-input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}.ase-photo-list{display:grid;gap:5px;margin-top:4px}.ase-photo-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:6px;background:var(--theme-bg-_151c23,#151c23);color:var(--theme-ink-_cad2d8,#cad2d8);font-size:9px}.ase-photo-item span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ase-photo-item button{flex:0 0 auto;border:0;border-radius:4px;padding:5px 7px;background:var(--theme-bg-_341617,#341617);color:var(--lv-danger,#a92c33);font-size:8px;font-weight:900;cursor:pointer}.ase-gallery-note{grid-column:1/-1;margin-top:-2px;color:var(--theme-ink-_77838e,#77838e);font-size:8px;line-height:1.45}.ase-submit{grid-column:1/-1;height:42px;border:0;border-radius:8px;background:linear-gradient(180deg,#d61f26,#a9151b);color:#fff;font-size:9px;font-weight:900;cursor:pointer}.ase-submit:disabled{opacity:.55;cursor:wait}.ase-info{grid-column:1/-1;padding:9px 11px;border:1px solid var(--theme-line-_2d5f40,#2d5f40);border-radius:8px;background:var(--theme-bg-_152c1e,#152c1e);color:var(--theme-ink-_a6dfb8,#a6dfb8);font-size:8px;line-height:1.5}.ase-error{padding:10px 12px;border:1px solid var(--theme-line-_6c292e,#6c292e);border-radius:8px;background:var(--theme-bg-_341617,#341617);color:var(--lv-danger,#a92c33);font-size:9px}.ase-ok{padding:10px 12px;border:1px solid var(--theme-line-_2d5f40,#2d5f40);border-radius:8px;background:var(--theme-bg-_152c1e,#152c1e);color:var(--theme-ink-_a6dfb8,#a6dfb8);font-size:9px}@media(max-width:700px){.ase-bar{align-items:flex-start;flex-direction:column}.ase-toggle{width:100%}.ase-form,.ase-upload{grid-template-columns:1fr}.ase-field.wide,.ase-submit,.ase-upload,.ase-info,.ase-gallery-note{grid-column:auto}}
      .ase-field,.ase-upload-card{min-width:0}.ase-field input{width:100%;min-width:0;box-sizing:border-box;padding:10px;border:1px solid var(--lv-control-border);border-radius:8px;background:var(--lv-control-bg);color:var(--lv-text-primary);font-size:14px}.ase-field span,.ase-bar small,.ase-info,.ase-gallery-note{font-size:12px}.ase-bar strong{font-size:16px}.ase-toggle,.ase-submit{min-height:44px;font-size:13px}
    `}</style>

    <div className="ase-bar">
      <div><strong>Management Site Visit Entry</strong><small>Quick entry for Admins and Managers. Add several gallery photos to the same visit.</small></div>
      <button type="button" className="ase-toggle" data-lv-button="primary" disabled={saving} aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? "CLOSE" : "+ ADD SITE VISIT"}</button>
    </div>

    {error && <div className="ase-error" role="alert">{error}</div>}
    {notice && <div className="ase-ok" role="status">{notice}</div>}
    {offline && <div className="ase-error" role="status">Offline — reconnect before submitting. Your selected photos and notes are still here.</div>}

    {open && <form className="ase-form" onSubmit={submit} aria-busy={saving}>
      <div className="ase-info"><strong>MANAGEMENT ENTRY</strong> · GPS is not required. Select the responsible employee. The visit will be saved first, then the selected employee’s verified WhatsApp account will send the site visit update.</div>
      <label className="ase-field"><span>PROJECT</span><select value={form.projectId} onChange={(event) => setForm((value) => ({ ...value, projectId: event.target.value }))} disabled={loading}><option value="">{loading ? "Loading projects…" : "Select project"}</option>{projects.map((project) => <option key={project.Project_ID} value={project.Project_ID}>{project.Project_ID} · {project.Project_Name || project.Client_Name || "Project"}</option>)}</select></label>
      <label className="ase-field"><span>ISSUE AS</span><select value={form.employeeId} onChange={(event) => setForm((value) => ({ ...value, employeeId: event.target.value }))} disabled={loading}><option value="">Select responsible employee</option>{employees.map((employee) => <option key={employee.Employee_ID} value={employee.Employee_ID}>{employee.Employee_ID} · {employee.Employee_Name || "Employee"}</option>)}</select></label>

      <label className="ase-field"><span>VISIT DATE</span><input type="date" required value={form.visitDate} onChange={event=>setForm(value=>({...value,visitDate:event.target.value}))}/></label>
      <label className="ase-field"><span>PURPOSE</span><input value={form.purpose} onChange={event=>setForm(value=>({...value,purpose:event.target.value}))} maxLength={300}/></label>
      <div className="ase-upload">
        <div className="ase-upload-card">
          <strong>SITE PHOTOS</strong>
          <small>{fileSummary(visitPhotos, "Take a photo or add pictures from your gallery")}</small>
          <div className="ase-upload-actions">
            <label className="ase-photo-action camera" htmlFor={visitCameraId}>📷 TAKE PHOTO</label>
            <label className="ase-photo-action" htmlFor={visitGalleryId}>ADD FROM GALLERY</label>
          </div>
          <input id={visitCameraId} className="ase-file-input" type="file" disabled={saving} accept="image/*" capture="environment" onChange={(event) => { choosePhotos("visit", event.target.files); event.target.value = ""; }} />
          <input id={visitGalleryId} className="ase-file-input" type="file" disabled={saving} accept="image/*" multiple onChange={(event) => { choosePhotos("visit", event.target.files); event.target.value = ""; }} />
          {visitPhotos.length > 0 && <div className="ase-photo-list">{visitPhotos.map((file, index) =>
            <div className="ase-photo-item" key={`${index}-${file.name}-${file.lastModified}`}><span>{file.name}</span><button type="button" disabled={saving} onClick={() => removePhoto("visit", index)} aria-label={`Remove site photo ${index + 1}`}>REMOVE</button></div>
          )}</div>}
        </div>
        <div className="ase-upload-card">
          <strong>PROBLEM PHOTOS · OPTIONAL</strong>
          <small>{fileSummary(problemPhotos, "Take a problem photo or add pictures from your gallery")}</small>
          <div className="ase-upload-actions">
            <label className="ase-photo-action camera" htmlFor={problemCameraId}>📷 TAKE PHOTO</label>
            <label className="ase-photo-action" htmlFor={problemGalleryId}>ADD FROM GALLERY</label>
          </div>
          <input id={problemCameraId} className="ase-file-input" type="file" disabled={saving} accept="image/*" capture="environment" onChange={(event) => { choosePhotos("problem", event.target.files); event.target.value = ""; }} />
          <input id={problemGalleryId} className="ase-file-input" type="file" disabled={saving} accept="image/*" multiple onChange={(event) => { choosePhotos("problem", event.target.files); event.target.value = ""; }} />
          {problemPhotos.length > 0 && <div className="ase-photo-list">{problemPhotos.map((file, index) =>
            <div className="ase-photo-item" key={`${index}-${file.name}-${file.lastModified}`}><span>{file.name}</span><button type="button" disabled={saving} onClick={() => removePhoto("problem", index)} aria-label={`Remove problem photo ${index + 1}`}>REMOVE</button></div>
          )}</div>}
        </div>
      </div>
      <div className="ase-gallery-note">{totalPhotos} / {MAX_TOTAL_PHOTOS} photos selected. Take multiple photos one by one, or add them from the gallery. Photos are compressed before upload. Admin and Manager uploads do not require GPS verification.</div>

      <label className="ase-field wide"><span>SITE NOTES / PROBLEM · OPTIONAL</span><textarea value={form.problemDetails} onChange={(event) => setForm((value) => ({ ...value, problemDetails: event.target.value }))} placeholder="What happened on site? Add a short note only if needed."/></label>
      {uploadStage && <div className="ase-info" role="status" aria-live="polite">{uploadStage}</div>}
      <button className="ase-submit" data-lv-button="primary" disabled={saving || loading || offline}>{saving ? "PREPARING / UPLOADING…" : "SUBMIT SITE VISIT"}</button>
    </form>}
  </section>;
}
