import DeveloperCreditLink from "@/components/developer-credit-link";
import { certificateContent, certificateCompanyName } from "../lib/certificate-content";

type Certificate = {
  type: "employee" | "intern" | "project" | "building";
  name: string; address: string; position: string; subject: string;
  reference: string; certificateId: string; issuedAt: string;
  description: string; fatherName?: string; motherName?: string; nidNo?: string; qrUrl?: string; verificationUrl?: string;
  institution?: string; department?: string; studentId?: string; supervisor?: string; trainingArea?: string; serviceFrom?: string; serviceTo?: string;
};

export const certificateStyles = `
@font-face{font-family:"Certificate Bengali";src:url("/fonts/noto-sans-bengali-400.woff2") format("woff2");font-style:normal;font-weight:400;font-display:block}
.lv-cert-scroll{overflow-x:auto;width:100%}
.lv-cert.lv-cert-v2{box-sizing:border-box!important;isolation:isolate;position:relative;display:flex!important;flex-direction:column;width:794px;min-height:1122px;margin:0 auto;background:#fff!important;color:#14243c!important;border:0!important;padding:40px 49px 30px!important;font:15px/1.65 Arial,Helvetica,"Certificate Bengali",sans-serif!important;box-shadow:0 12px 40px #243c4922;color-scheme:light;text-align:left;overflow:visible}
.lv-cert.lv-cert-v2 *{box-sizing:border-box;font-family:inherit;text-shadow:none!important}
.lv-cert-v2 .lv-cert-accent{position:absolute;top:2px;left:0;width:100%;height:8px;display:block;pointer-events:none}
.lv-cert-v2 .lv-cert-brand{display:flex;align-items:center;justify-content:space-between;padding-bottom:20px;border-bottom:1px solid #d9e0e3;gap:20px}
.lv-cert-v2 .lv-cert-lockup{display:flex;align-items:center;gap:12px}
.lv-cert-v2 .lv-cert-logo{display:block;width:58px;height:54px;object-fit:contain;flex:none}
.lv-cert-v2 .lv-cert-brandwords{display:flex;flex-direction:column}
.lv-cert-v2 .lv-cert-brandwords strong{color:#14243c!important;font-size:32px!important;line-height:1!important;letter-spacing:-1.1px!important;font-weight:900!important;white-space:nowrap}
.lv-cert-v2 .lv-cert-brandwords strong span,.lv-cert-v2 .lv-cert-red{color:#2f753c!important}
.lv-cert-v2 .lv-cert-brandwords small{font-size:9px!important;letter-spacing:2px!important;font-weight:700!important;margin-top:6px;color:#14243c!important;white-space:nowrap}
.lv-cert-v2 .lv-cert-slogan{font-size:10px!important;color:#53635d!important;text-align:right;line-height:1.5;letter-spacing:1.1px;text-transform:uppercase;flex:none}
.lv-cert-v2 .lv-cert-ref{display:grid;grid-template-columns:1.45fr 1.1fr .8fr;gap:18px;margin-top:20px}
.lv-cert-v2 .lv-cert-ref.lv-cert-ref-short{grid-template-columns:1fr .8fr}
.lv-cert-v2 .lv-cert-ref div{min-width:0;overflow-wrap:anywhere}
.lv-cert-v2 .lv-cert-ref div+div{border-left:1px solid #d9e0e3;padding-left:16px}
.lv-cert-v2 .lv-cert-label{font-size:9.5px!important;letter-spacing:1.5px!important;font-weight:700!important;text-transform:uppercase;color:#66756e!important;display:block;margin-bottom:6px;line-height:1.4}
.lv-cert-v2 .lv-cert-value{font-size:12.6px!important;font-weight:700!important;color:#14243c!important;line-height:1.4}
.lv-cert-v2 .lv-cert-heading{text-align:center;margin:33px 0 25px}
.lv-cert-v2 .lv-cert-eyebrow{font-size:9px!important;letter-spacing:3px!important;font-weight:700!important;color:#597367!important;text-transform:uppercase}
.lv-cert-v2 .lv-cert-title{font-size:35px!important;line-height:1.08!important;letter-spacing:-.7px!important;margin:10px 0 12px!important;font-weight:800!important;text-transform:uppercase;color:#14243c!important;text-align:center;overflow-wrap:anywhere}
.lv-cert-v2 .lv-cert-concern{display:flex;align-items:center;gap:13px;justify-content:center;font-size:9px!important;letter-spacing:2.4px!important;font-weight:700!important;color:#14243c!important}
.lv-cert-v2 .lv-cert-concern:before,.lv-cert-v2 .lv-cert-concern:after{content:"";height:1px;width:78px;background:#2f753c}
.lv-cert-v2 .lv-cert-body{font-size:15px!important;line-height:1.65!important;color:#233348!important;overflow-wrap:anywhere}
.lv-cert-v2 .lv-cert-body p{font-size:15px!important;line-height:1.65!important;color:#233348!important;margin:0 0 14px!important;text-align:left!important;font-weight:400!important}
.lv-cert-v2 .lv-cert-body strong{font-weight:700!important;color:#14243c!important}
.lv-cert-v2 .lv-cert-body .lv-cert-person{font-size:16.5px!important}
.lv-cert-v2 .lv-cert-body .lv-cert-designation{font-size:16.2px!important}
.lv-cert-v2 .lv-cert-identity{display:grid;grid-template-columns:1fr 1fr;background:#f4f7f4!important;border:1px solid #dbe4dc;border-left:3px solid #2f753c;border-radius:3px;margin:16px 0 19px;padding:4px 12px}
.lv-cert-v2 .lv-cert-identity div{padding:9px 10px;display:grid;grid-template-columns:106px minmax(0,1fr);gap:8px;font-size:13px!important;align-items:baseline;color:#233348!important}
.lv-cert-v2 .lv-cert-identity div:nth-child(-n+2){border-bottom:1px solid #dbe4dc}
.lv-cert-v2 .lv-cert-identity div:nth-child(even){border-left:1px solid #dbe4dc}
.lv-cert-v2 .lv-cert-identity b{color:#5a6c62!important;font-size:11px!important}
.lv-cert-v2 .lv-cert-identity span{color:#233348!important}
.lv-cert-v2 .lv-cert-period{padding:10px 0 12px;border-bottom:1px solid #d9e0e3;margin-bottom:16px;display:flex;gap:14px;align-items:baseline}
.lv-cert-v2 .lv-cert-period .lv-cert-label{margin:0;white-space:nowrap}
.lv-cert-v2 .lv-cert-period strong{font-size:14px!important}
.lv-cert-v2 .lv-cert-duty{padding-left:19px;position:relative;margin:0 0 5px}
.lv-cert-v2 .lv-cert-duty:before{content:"";width:6px;height:6px;border:1.5px solid #367d45;position:absolute;left:2px;top:9px;transform:rotate(45deg)}
.lv-cert-v2 .lv-cert-duty p{margin:0!important}
.lv-cert-v2 .lv-cert-space{height:0}
.lv-cert-v2 .lv-cert-duty+.lv-cert-space{height:11px}
.lv-cert-v2 .lv-cert-body>p:last-child{margin-bottom:0!important}
.lv-cert-v2 .lv-cert-signatures{margin-top:auto;display:flex;align-items:flex-end;justify-content:space-between;padding:26px 0 28px;gap:20px;break-inside:avoid}
.lv-cert-v2 .lv-cert-verify{display:flex;align-items:center;gap:12px}
.lv-cert-v2 .lv-cert-verify img{display:block;width:96px;height:96px;object-fit:contain;background:#fff!important;padding:3px;border:1px solid #e1e5e2;border-radius:4px}
.lv-cert-v2 .lv-cert-verify strong{font-size:12px!important;color:#14243c!important;display:block;margin-bottom:5px}
.lv-cert-v2 .lv-cert-verify span{font-size:10px!important;color:#66756e!important;line-height:1.5;display:block}
.lv-cert-v2 .lv-cert-signatory{width:230px;text-align:center;padding-top:40px;flex:none}
.lv-cert-v2 .lv-cert-signatory:before{content:"";display:block;border-top:1px solid #233348;margin-bottom:8px}
.lv-cert-v2 .lv-cert-signatory strong{font-size:13px!important;color:#14243c!important;display:block}
.lv-cert-v2 .lv-cert-signatory span{display:block;font-size:11px!important;color:#66756e!important;margin-top:4px}
.lv-cert-v2 .lv-cert-footer{border-top:2px solid #2f753c;padding-top:13px;display:grid;grid-template-columns:1fr 1fr;gap:12px;color:#5b6870!important;font-size:9px!important;line-height:1.55;break-inside:avoid}
.lv-cert-v2 .lv-cert-footer strong{color:#14243c!important;font-size:10px!important}
.lv-cert-v2 .lv-cert-footer .lv-cert-footer-right{text-align:right}
.lv-cert-v2 .lv-cert-credit,.lv-cert-v2 .lv-cert-credit a{font-size:8px!important;color:#67766c!important;margin-top:5px}
@media print{@page{size:A4 portrait;margin:0}html,body{margin:0!important;padding:0!important;background:#fff!important}.lv-cert-scroll{overflow:visible}.lv-cert.lv-cert-v2{width:210mm!important;min-height:296.8mm!important;margin:0!important;box-shadow:none!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}
`;

function EmphasizedText({ value, issued }: { value: string; issued: Certificate }) {
  const terms = [issued.name, issued.position, issued.institution || "", certificateCompanyName, "Land View Engineer & Architects", "LAND VIEW — Engineering & Architectural Consultancy"].filter(Boolean);
  const escaped = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(${escaped.join("|")}|\\b\\d{1,2}(?:st|nd|rd|th)? [A-Z][a-z]+ \\d{4}\\b)`, "gi");
  return <>{value.split(pattern).map((part, index) => index % 2 ? <strong key={index} className={part.toLowerCase() === issued.name.toLowerCase() ? "lv-cert-person" : part.toLowerCase() === issued.position.toLowerCase() ? "lv-cert-designation" : undefined}>{part}</strong> : part)}</>;
}

function certificateTitle(issued: Certificate) {
  const subject = String(issued.subject || "").trim();
  if (subject) return subject.replace(/\s+certificate$/i, "").trim();
  if (issued.type === "intern") return "Internship";
  if (issued.type === "employee") return "Employee";
  if (issued.type === "project") return "Project";
  return "Building";
}

function dateOnly(value?: string) {
  if (!value) return "—";
  const d = new Date(`${value}T00:00:00+06:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" });
}

export function CertificateDocument({ issued }: { issued: Certificate }) {
  const content = certificateContent(issued);
  const date = new Date(issued.issuedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Dhaka" });
  const title = certificateTitle(issued);
  const showEmployeeIdentity = issued.type === "employee" && (issued.fatherName || issued.motherName || issued.nidNo || issued.reference);
  const showInternIdentity = issued.type === "intern" && (issued.institution || issued.department || issued.studentId || issued.serviceFrom || issued.serviceTo);

  return <div className="lv-cert-scroll"><article className="lv-cert lv-cert-v2" id="landview-certificate-document">
    <style>{certificateStyles}</style>
    <svg className="lv-cert-accent" viewBox="0 0 794 8" preserveAspectRatio="none" aria-hidden="true"><rect width="572" height="8" fill="#14243c"/><rect x="572" width="222" height="8" fill="#2f753c"/></svg>
    <header className="lv-cert-brand">
      <div className="lv-cert-lockup"><img className="lv-cert-logo" src="/land-view-logo.svg" alt="LAND VIEW logo"/><div className="lv-cert-brandwords"><strong>LAND <span>VIEW</span></strong><small>ARCHITECTS &amp; ENGINEERS</small></div></div>
      <div className="lv-cert-slogan">Build a safer<br/>tomorrow</div>
    </header>
    <section className={issued.reference ? "lv-cert-ref" : "lv-cert-ref lv-cert-ref-short"}>
      <div><span className="lv-cert-label">Certificate no.</span><span className="lv-cert-value">{issued.certificateId}</span></div>
      {issued.reference && <div><span className="lv-cert-label">Reference</span><span className="lv-cert-value">{issued.reference}</span></div>}
      <div><span className="lv-cert-label">Date of issue</span><span className="lv-cert-value">{date}</span></div>
    </section>
    <section className="lv-cert-heading">
      <div className="lv-cert-eyebrow">Official professional credential</div>
      <h2 className="lv-cert-title">{title} <span className="lv-cert-red">Certificate</span></h2>
      <div className="lv-cert-concern">TO WHOM IT MAY CONCERN</div>
    </section>
    <div className="lv-cert-body">
      {content.opening !== "complete" && <p>This is to certify that <strong className="lv-cert-person">{issued.name}</strong>{issued.address && <>, of {issued.address}</>}{content.opening === "continuation" ? <>, <EmphasizedText value={content.continuation} issued={issued}/></> : issued.type === "employee" ? <>, has served in the capacity of <strong className="lv-cert-designation">{issued.position}</strong> at <strong>{certificateCompanyName}</strong>.</> : issued.type === "intern" ? <>, has completed practical training / internship with <strong>{certificateCompanyName}</strong>{issued.position ? <> in the role of <strong className="lv-cert-designation">{issued.position}</strong></> : null}.</> : <> is the {issued.position.toLowerCase()} associated with the subject stated below.</>}</p>}
      {showEmployeeIdentity && <div className="lv-cert-identity">
        <div><b>Father's Name:</b><span>{issued.fatherName || "—"}</span></div>
        <div><b>Mother's Name:</b><span>{issued.motherName || "—"}</span></div>
        <div><b>NID No:</b><span>{issued.nidNo || "—"}</span></div>
        <div><b>Employee ID:</b><span>{issued.reference || "—"}</span></div>
      </div>}
      {showInternIdentity && <div className="lv-cert-identity">
        <div><b>Institute:</b><span>{issued.institution || "—"}</span></div>
        <div><b>Department:</b><span>{issued.department || "—"}</span></div>
        <div><b>Student ID:</b><span>{issued.studentId || issued.reference || "—"}</span></div>
        <div><b>Internship:</b><span>{dateOnly(issued.serviceFrom)} – {dateOnly(issued.serviceTo)}</span></div>
      </div>}
      {content.lines.map((line, i) => !line ? <div className="lv-cert-space" key={i}/> : /^[•●▪-]\s*/.test(line) ? <div className="lv-cert-duty" key={i}><p><EmphasizedText value={line.replace(/^[•●▪-]\s*/, "")} issued={issued}/></p></div> : /^Service Period:\s*\S/i.test(line) ? <div className="lv-cert-period" key={i}><span className="lv-cert-label">Service period</span><strong>{line.replace(/^Service Period:\s*/i, "")}</strong></div> : <p key={i}><EmphasizedText value={line} issued={issued}/></p>)}
    </div>
    <section className="lv-cert-signatures">
      <div className="lv-cert-verify">{issued.qrUrl && <img src={issued.qrUrl} alt="Certificate verification QR"/>}<div><strong>{issued.qrUrl ? "Verify Certificate" : "Verification unavailable"}</strong><span>{issued.qrUrl ? <>Scan to check authenticity<br/>and current status.</> : "QR becomes available after issuance."}</span></div></div>
      <div className="lv-cert-signatory"><strong>Authorized Signatory</strong><span>{certificateCompanyName}</span></div>
    </section>
    <footer className="lv-cert-footer">
      <div><strong>LAND VIEW Architects &amp; Engineers</strong><br/>Feni Sadar, Feni, Bangladesh<br/>info@landview.com.bd</div>
      <div className="lv-cert-footer-right"><strong>www.landview.com.bd</strong><br/>+88 0140 80 80 400 · +88 01902 500 400<div className="lv-cert-credit"><DeveloperCreditLink /></div></div>
    </footer>
  </article></div>;
}

export async function printCertificate() {
  const source = document.getElementById("landview-certificate-document");
  if (!source) throw new Error("Open a certificate before printing.");
  const popup = window.open("", "_blank");
  if (!popup) throw new Error("Allow pop-ups to print this certificate.");
  popup.document.open();
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><base href="${window.location.origin}/"><title>LAND VIEW Certificate</title></head><body>${source.outerHTML}</body></html>`);
  popup.document.close();
  try {
    await Promise.all(Array.from(popup.document.images).map(image => image.decode()));
    await popup.document.fonts.ready;
    const paper = popup.document.getElementById("landview-certificate-document")!;
    const height = paper.getBoundingClientRect().height;
    if (height > 1123) {
      const scale = 1123 / height;
      if (scale < .8) throw new Error("The certificate statement is too long for a readable A4 page. Shorten it before printing.");
      paper.style.zoom = String(scale);
    }
    popup.focus();
    popup.print();
  } catch (error) {
    popup.close();
    throw new Error(error instanceof Error && error.message.includes("too long") ? error.message : "The certificate images could not load. Please retry before printing.");
  }
}
