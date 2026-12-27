import { NextRequest, NextResponse } from "next/server";
import { headers, printable, printableBangla, requireReader, money } from "@/lib/d1-documents";
import { documentPage, documentTable, escapeDocumentText as e } from "@/lib/document-a4";
import { buildProjectStatementV43 } from "@/lib/project-statement-v43";
import { selectRows } from "@/lib/supabase-data";
import { buildBanglaAgreement } from "@/lib/construction-agreements-bangla.mjs";
import { agreementTypes, AgreementInputError, fileCode, ownerPackage, parseAgreement, resolveAgreement, validateSelection } from "@/lib/construction-agreements.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Source = { id:string; party:"owner"|"contractor"; reference:string; label:string; amount:number; rate:number; quantity:number; unit:string; counterparty:string };
type Project = { code:string; name:string; client:string; location:string };
const firm = "LAND VIEW Architects & Engineers";
const office = "2nd Floor, F. Rahman AC Market, SSK Road, Feni Sadar, Feni-3900, Bangladesh";
const clean = (v:unknown, max=220) => String(v ?? "").trim().slice(0,max);
const json = (data:unknown,status=200) => NextResponse.json(data,{status,headers});
function errorResult(error:unknown) {
  const status = Number((error as {status?:number})?.status);
  if (error instanceof AgreementInputError) return json({success:false,error:error.message},400);
  if ([400,401,403,404,409].includes(status)) return json({success:false,error:status===401?"Sign in again.":status===403?"Billing management access required.":status===404?"Project not found.":"The billing record cannot be used. Reload the project."},status);
  return json({success:false,error:"The financial source is unavailable. No document was generated. Reload or contact billing administration."},503);
}
async function sources(request:NextRequest, code:string, party:string):Promise<{project:Project;sources:Source[]}> {
  // Authorization before any data read; document access is stricter than a client statement.
  await requireReader(request);
  if (party === "owner") {
    const statement=await buildProjectStatementV43(request,code);
    return {project:statement.project,sources:statement.invoices.filter(b=>b.net>0).map(b=>({
      id:b.billCode,party:"owner",reference:[b.billCode,b.invoiceCode].filter(Boolean).join(" / "),
      label:[b.service||b.billCode,b.category,b.billDate].filter(Boolean).join(" · "),amount:b.net,rate:0,quantity:1,unit:"",counterparty:""
    }))};
  }
  if (party !== "contractor") throw new AgreementInputError("Choose the parties.");
  const projects=await selectRows("projects",{select:"id,project_code,project_name,client_name_snapshot,location",filters:{project_code:code},limit:2});
  if (projects.length!==1 || projects[0].project_code!==code || !projects[0].id) throw Object.assign(Error("Project not found"),{status:404});
  const p=projects[0];
  const rows=await selectRows("project_contractor_contracts",{filters:{project_id:p.id,active:true},order:"category:asc",limit:501});
  if(rows.length>500) throw Error("Contract list limit exceeded.");
  return {project:{code,name:clean(p.project_name),client:clean(p.client_name_snapshot),location:clean(p.location)},sources:rows.filter(c=>clean(c.party_type).toLowerCase()==="contractor" && Number(c.contract_quantity)>0 && Number(c.agreed_rate)>0 && c.contractor_name && c.billing_unit).map(c=>({
    id:clean(c.id,120),party:"contractor",reference:"Contract "+clean(c.id,120),label:[clean(c.contractor_name),clean(c.category)].filter(Boolean).join(" · "),
    amount:0,rate:Number(c.agreed_rate),quantity:Number(c.contract_quantity),unit:clean(c.billing_unit,50),counterparty:clean(c.contractor_name)
  }))};
}
export async function GET(request:NextRequest) {
  try {
    const code=fileCode(request.nextUrl.searchParams.get("project"));
    const party=request.nextUrl.searchParams.get("party")||"owner";
    validateSelection(party,"slab");
    return json({success:true,data:await sources(request,code,party)});
  } catch(error) { return errorResult(error); }
}
const section=(heading:string,body:string)=>'<section class="lv-doc-section" style="margin:0"><h2 style="margin:0 0 1.3mm">'+e(heading)+'</h2><div style="font-size:9.5pt;line-height:1.35;white-space:pre-wrap">'+e(body)+'</div></section>';
const signatures=(a:string,b:string,witnesses=false)=>'<section style="break-inside:avoid;margin-top:5mm"><div class="lv-doc-signatures" style="margin-top:12mm"><div><strong>'+e(a)+'</strong><br>Name / designation: __________________<br>Date: __________________</div><div><strong>'+e(b)+'</strong><br>Name / designation: __________________<br>Date: __________________</div></div>'+(witnesses?'<div class="lv-doc-signatures" style="margin-top:12mm"><div>Witness 1 · Signature<br>Name: __________________<br>Address: __________________</div><div>Witness 2 · Signature<br>Name: __________________<br>Address: __________________</div></div>':"")+'</section>';
const banglaSignatures=(a:string,b:string,witnesses=false)=>'<section style="break-inside:avoid;margin-top:5mm"><div class="lv-doc-signatures" style="margin-top:12mm"><div><strong>'+e(a)+'</strong><br>নাম / পদবি: __________________<br>তারিখ: __________________</div><div><strong>'+e(b)+'</strong><br>নাম / পদবি: __________________<br>তারিখ: __________________</div></div>'+(witnesses?'<div class="lv-doc-signatures" style="margin-top:12mm"><div>সাক্ষী ১ · স্বাক্ষর<br>নাম: __________________<br>ঠিকানা: __________________</div><div>সাক্ষী ২ · স্বাক্ষর<br>নাম: __________________<br>ঠিকানা: __________________</div></div>':"")+'</section>';
function banglaDocument(input:ReturnType<typeof parseAgreement>,data:{project:Project;sources:Source[]},value:ReturnType<typeof resolveAgreement>){
  const copy=buildBanglaAgreement(input,data.project,value,data.sources.find(s=>s.id===input.source));
  const sections=(rows:string[][])=>rows.map(([heading,body])=>section(heading,body)).join("");
  const columns=[{label:"বিবরণ",width:41},{label:"সম্মত ভিত্তি",width:59}];
  const fields=copy.fields as [string,string][];
  const common={subtitle:copy.packageTitle,ref:input.reference,invoiceLayout:true};
  const proposal=documentPage({...common,title:copy.titleProposal,page:"প্রস্তাবপত্র",fields,bodyHtml:
    sections(copy.proposalIntro)+documentTable("আর্থিক প্রস্তাব",[{label:"বিবরণ",width:41},{label:"প্রস্তাবিত ভিত্তি",width:59}],copy.offerRows)+sections(copy.proposalAfterTable)+banglaSignatures(copy.proposalSignatures[0],copy.proposalSignatures[1])});
  const deed1=documentPage({...common,title:copy.titleDeed,page:"চুক্তিপত্র · ১ / ২",fields,bodyHtml:
    sections(copy.deedIntro)+documentTable("আর্থিক বিবরণ",columns,copy.commercialRows)+sections(copy.deedAfterTable)});
  const deed2=documentPage({...common,title:copy.titleDeed,page:"চুক্তিপত্র · ২ / ২",fields:copy.deed2Fields as [string,string][],bodyHtml:
    sections(copy.deed2Sections)+banglaSignatures(copy.deedSignatures[0],copy.deedSignatures[1],true)});
  return printableBangla(copy.printTitle,input.print==="proposal"?proposal:input.print==="deed"?deed1+deed2:proposal+deed1+deed2);
}
export async function POST(request:NextRequest) {
  try {
    // The management proxy enforces the production origin; verify locally too.
    const origin=request.headers.get("origin");
    if (!origin || new URL(origin).host!==request.nextUrl.host) return json({success:false,error:"Invalid request origin."},403);
    if (!(request.headers.get("content-type")||"").startsWith("application/x-www-form-urlencoded")) return json({success:false,error:"Invalid print request."},400);
    if (Number(request.headers.get("content-length")||0)>16000) return json({success:false,error:"Print request too large."},400);
    const body=await request.text();
    if(body.length>16000) return json({success:false,error:"Print request too large."},400);
    const input=parseAgreement(new URLSearchParams(body));
    const data=await sources(request,input.project,input.party);
    const value=resolveAgreement(input,data.sources);
    const p=data.project;
    const owner=input.party==="owner";
    const pkg=owner?ownerPackage(input.packageType):null;
    const counterparty=owner?p.client:value.counterparty;
    if(!counterparty) throw new AgreementInputError("Register the counterparty's name in the project or contract first.");
    if(input.language==="bn") return banglaDocument(input,data,value);
    const first=owner?counterparty:firm, second=owner?firm:counterparty;
    const firstRole=owner?"Owner / Client":"Engaging party · LAND VIEW", secondRole=owner?"LAND VIEW · Executing party":"Labour contractor";
    const date=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Dhaka",day:"2-digit",month:"long",year:"numeric"}).format(new Date());
    const work=agreementTypes[input.kind as keyof typeof agreementTypes];
    const period=input.kind==="slab"?input.unit:new Intl.DateTimeFormat("en-GB",{timeZone:"UTC",month:"long",year:"numeric"}).format(new Date(input.unit+"-01T00:00:00Z"));
    const material=input.materials==="engaging"?first+" supplies agreed materials.":input.materials==="executing"?second+" supplies agreed materials.":"Materials are divided as follows:";
    const packageTitle=pkg?.title||"Labour Subcontract";
    const terms=(pkg?pkg.terms:material)+(input.materialDetails?" "+(input.packageType==="complete"?"Specification / BOQ: ":"Details: ")+input.materialDetails:"");
    const workScope=(pkg?pkg.scope+"\n":"")+input.scope+(input.exclusions?"\nExcluded: "+input.exclusions:"");
    const payment=input.kind==="slab"?"Payment is assessed for this named roof slab after agreed completion, measurement and acceptance.":"Payment is assessed only for the named calendar month after review of completed work and agreed monthly performance.";
    const fields=[["File ID",p.code],["Project",p.name||p.code],["Location",p.location||"As identified by the parties"],["Work unit / period",period],["Billing basis",work],["Generated",date]] as const;
    const amount=money(value.amount);
    const commercial= documentTable("Commercial particulars",[{label:"Particulars",width:41},{label:"Agreed basis",width:59}],[
      [input.print==="proposal"?"Proposed work value (BDT)":"Work value (BDT)",amount],["Pricing basis",value.rateText],["Billing / contract reference",value.reference],
      ["Source description",value.description],["Work period",input.start+" to "+input.end],
      ["Payment timing",input.dueDays+" days after acceptance and valid bill, subject to agreed adjustments"],
      ["Retention",input.retention+"% of this work value; release after acceptance and defect period, subject to documented deductions"],
      ["Defect correction period",input.defects+" days from acceptance (without limiting statutory obligations)"]
    ]);
    const offerTable=documentTable("Commercial proposal",[{label:"Particulars",width:41},{label:"Proposed basis",width:59}],[
      ["Work value (BDT)",amount],["Pricing",value.rateText],["Billing reference",value.reference],
      ["Work dates",input.start+" to "+input.end],["Payment / retention",input.dueDays+" days from acceptance and valid bill; "+input.retention+"% retention; "+input.defects+" days defect period"]
    ]);
    const proposal=documentPage({title:"CONSTRUCTION PROPOSAL",subtitle:packageTitle,ref:input.reference,page:"Proposal letter",fields,invoiceLayout:true,bodyHtml:
      section("To: "+counterparty,input.counterpartyAddress)+section("Subject: Proposal for "+work+" — "+period,"Dear Sir / Madam,\nLAND VIEW proposes the following project-specific arrangement, subject to mutual agreement and execution of the separate deed.")+
      section("Scope of work",workScope)+offerTable+
      section("Material responsibility",terms)+section("Acceptance","This proposal is not an invoice, payment receipt, work certification or binding instruction to commence. Proceed only after the parties execute the deed and agree any required formalities.")+
      signatures("For LAND VIEW","Received / acknowledged by "+counterparty)
    });
    const deed1=documentPage({title:"CONSTRUCTION AGREEMENT",subtitle:packageTitle,ref:input.reference,page:"Deed · 1 of 2",fields,invoiceLayout:true,bodyHtml:
      section("1. Parties",first+" ("+firstRole+")\nAddress: "+(owner?input.counterpartyAddress:office)+"\n\n"+second+" ("+secondRole+")\nAddress: "+(owner?office:input.counterpartyAddress))+
      section("2. Work and scope",workScope)+
      commercial+section("3. Materials and resources",terms)+
      section("4. Payment and measurement",payment+" Only the value of this work unit or period is covered; previous payments and advances shall be reconciled through the existing billing/ledger. The reference identifies the source, not an additional charge. No duplicate bill may be issued.")
    });
    const deed2=documentPage({title:"CONSTRUCTION AGREEMENT",subtitle:packageTitle,ref:input.reference,page:"Deed · 2 of 2",fields:[["File ID",p.code],["Work unit / period",period],["Agreed amount",amount],["Billing reference",value.reference]],invoiceLayout:true,bodyHtml:
      section(owner?"5. Engineering supervision and workmanship":"5. Workmanship and site control",(owner?"LAND VIEW shall oversee the agreed construction works, verify conformity with approved drawings and specifications, coordinate inspections, and record material or workmanship deviations. ":"The executing party shall follow approved drawings, specifications and the site engineer's lawful instructions. ")+"Protect completed work and correct attributable defects within the agreed period. No concealed work shall proceed before required inspection.")+
      section("6. Safety and labour","Each party shall meet its legal obligations for site safety, workers, wages and statutory compliance. The executing party shall provide competent supervision, safe working methods and appropriate protective equipment. Unsafe work shall be stopped and promptly reported.")+
      section("7. Variation, time and completion","Any change to scope, price or programme requires written approval by both parties before execution. Delays caused by late access, materials, approvals or events beyond reasonable control shall be recorded and fairly assessed. Completion requires documented inspection and acceptance.")+
      section("8. Suspension, termination and dispute","Either party may give written notice of a material breach and reasonable opportunity to remedy it, subject to immediate suspension for unsafe conditions. Settlement shall cover properly accepted work and documented amounts due, without duplication. Parties shall first seek an amicable settlement; unresolved disputes shall be determined by the competent forum under Bangladesh law.")+
      section("9. Execution and declaration","By signing, both parties confirm they have read and understood the agreed scope, price, payment basis and conditions, have authority to sign, and enter voluntarily. This deed takes effect on execution and completion of any legally required formalities. Sign two identical copies; each party retains one. Applicable statutory rights are preserved.")+
      signatures(firstRole+" · "+first,secondRole+" · "+second,true)
    });
    return printable("Construction "+(input.print==="proposal"?"Proposal":input.print==="deed"?"Agreement":"Proposal and Agreement"),input.print==="proposal"?proposal:input.print==="deed"?deed1+deed2:proposal+deed1+deed2);
  } catch(error) { return errorResult(error); }
}
