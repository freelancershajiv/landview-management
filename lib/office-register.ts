export const bookStages = ["In Printing","Ready for Delivery","Delivered"];
export const documentStages = ["Held by LAND VIEW","Returned"];
export type Fields = Record<string,string>;
export function stage(row:Fields, book:boolean) {
  if(book&&row.delivery_status==="Partially delivered")return bookStages[1];
  if(!book&&row.return_status==="Partially returned")return documentStages[0];
  return book ? (row.delivery_status==="Pending" && row.printing_status==="In Printing"
    ? bookStages[0] : row.delivery_status) : row.return_status;
}

export function changes(data:Fields,book:boolean,prior?:Fields) {
  function field(key:string,required=true) {
    const value=typeof data[key]==="string"?data[key].trim():"";
    if((required&&!value)||value.length>(key==="remarks"?1200:200))throw Error("Check "+key.replaceAll("_"," "));
    return value;
  }
  const today=new Date(Date.now()+21600000).toISOString().slice(0,10);
  function date(key:string,min="") {
    const d=field(key);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||
       new Date(d).toISOString().slice(0,10)!==d||d>today||d<min)
      throw Error("Check "+key.replaceAll("_"," ")+" and the order of dates.");
    return d;
  }
  const status=field("status"), stages=book?bookStages:documentStages;
  const index=stages.indexOf(status);
  if(index<0||(prior&&index<stages.indexOf(stage(prior,book))))throw Error("Invalid status change.");
  const count=Number(field(book?"copies":"quantity"));
  if(!Number.isSafeInteger(count)||count<1||count>9999)throw Error("Enter a quantity from 1 to 9999.");
  const remarks=field("remarks",false);
  if(!book){
    const received=date("received_date"),form=field("document_form");
    if(!["Original","Copy","Certified Copy","Digital"].includes(form))throw Error("Check document form.");
    return {document_name:field("document_name"),document_type:field("document_type",false),
      document_form:form,quantity:count,collection_status:"Received",received_date:received,
      received_by:field("received_by"),return_status:status,returned_date:index?date("returned_date",received):null,
      returned_to:index?field("returned_to"):null,remarks};
  }
  const sent=prior&&!prior.sent_to_print_date&&!data.sent_to_print_date?null:date("sent_to_print_date");
  const ready=index?date("ready_date",sent||""):null;
  return {book_type:field("book_type"),revision:field("revision",false),copies:count,
    printer_name:field("printer_name",false),sent_to_print_date:sent,ready_date:ready,
    printing_status:index?(prior?.printing_status==="Collected from Printer"?"Collected from Printer":"Printed"):"In Printing",
    delivery_status:index?status:"Pending",delivered_date:index===2?date("delivered_date",ready!):null,
    delivered_to:index===2?field("delivered_to"):null,delivered_by:index===2?field("delivered_by"):null,remarks};
}

export const todayBD=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
export type EntryEvent={id:string;at:string;actor:string;action:string;values:Fields;amount:number;recipient:string;staff:string;date:string;reason:string;file?:string;signature?:string;group?:string;members?:string[]};
export type RecordData={noticeVersion?:1;language?:"en"|"bn";details:Fields;history:EntryEvent[];out:number};
export type OfficeRow=Fields & {meta:RecordData};
const marker="LV-REGISTER-V2\n";
// Persist metadata and movement history in the same version-checked D1 write.
export function unpack(row:Fields,book:boolean):RecordData{
  if(row.remarks?.startsWith(marker))return JSON.parse(row.remarks.slice(marker.length));
  const done=stage(row,book)===(book?"Delivered":"Returned");
  return {details:{notes:row.remarks||""},history:[],out:done?Number(row.copies||row.quantity):0};
}
export function display(row:Fields,book:boolean){
  const meta=unpack(row,book);
  return {...row,remarks:meta.details.notes,...meta.details,meta};
}
export function label(row:OfficeRow,book:boolean){
  return row.meta.out>0 && row.meta.out<Number(row.copies||row.quantity)
    ?(book?"Partially delivered":"Partially returned"):stage(row,book);
}
export function gaps(row:Fields,book:boolean){
  const keys=book?["printer_name","sent_to_print_date",...(stage(row,true)==="In Printing"?[]:["printed_date","collected_from_printer_date","ready_date"]),...(row.delivery_status==="Delivered"?["delivered_date","delivered_by","delivered_to"]:[])]:
    ["received_date","received_by",...(row.return_status==="Returned"?["returned_date","returned_to"]:[])];
  return keys.filter(k=>!String(row[k]??"").trim()).map(k=>k.replaceAll("_"," "));
}
export function duplicateKey(r:Fields,book:boolean){
  const keys=book?["book_type","revision"]:["document_name","document_form","number","received_date"];
  return JSON.stringify(keys.map(k=>String(r[k]??"").trim().replace(/\s+/g," ").toLowerCase()));
}
export function filtersFor(row:OfficeRow,book:boolean,days=30){
  const tags=[label(row,book)];
  const open=Number(row.copies||row.quantity)>row.meta.out;
  if(book&&open){
    const baseline=row.ready_date||row.sent_to_print_date;
    if(row.expected?row.expected<todayBD():baseline&&Date.parse(todayBD())-Date.parse(baseline)>days*86400000)tags.push("Overdue");
  }
  if(gaps(row,book).length)tags.push("Incomplete");
  if(!book&&open){
    tags.push(row.document_form==="Original"?"Originals held":row.document_form==="Digital"?"Digital held":"Copies held");
    if(row.return_due)tags.push("Pending return");
    if(row.return_due&&row.return_due<todayBD())tags.push("Overdue");
  }
  return tags;
}
export function prepare(input:Fields,book:boolean,actor:string,old?:Fields,file?:string){
  const action=input.action;
  const now=new Date().toISOString(),today=todayBD();
  const meta:RecordData=old?unpack(old,book):{details:{},history:[],out:0};
  if(book&&!old)meta.noticeVersion=1;
  const start=book?bookStages[0]:documentStages[0];
  const current=old?stage(old,book):start;
  const initial:Fields=old?{...old,...meta.details,remarks:meta.details.notes||""}:{};
  if(!old?!(action==="add"||book&&action==="reprint"):!["ready","handover","correct","attach"].includes(action))throw Error("Unknown register action.");
  function value(k:string,required=false,max=160){
    const v=typeof input[k]==="string"?input[k].trim():"";
    if((required&&!v)||v.length>max)throw Error("Check "+k.replaceAll("_"," "));
    return v;
  }
  function date(d:string,min="",max="9999-12-31"){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||d<min||d>max)throw Error("Check dates and their order.");
    return d;
  }
  let status=current,amount=0,recipient="",staff="",when=today;
  const fields:Fields={...initial};
  const reason=value("reason",action==="correct"||action==="reprint");
  if(!old||action==="correct"){
    const keys=book?["book_type","revision","copies","printer_name","sent_to_print_date"]:["document_name","document_type","document_form","quantity","received_date","received_by"];
    for(const k of keys)fields[k]=value(k);
    if(old&&book){
      for(const k of ["printed_date","collected_from_printer_date","ready_date","delivered_to","delivered_by","delivered_date"]){
        if(input[k]!==undefined&&value(k))fields[k]=value(k);
      }
      const first=meta.history.find(e=>e.action==="handover");
      if(first&&fields.ready_date>first.date)throw Error("Ready date cannot follow a handover.");
      if(old.delivery_status==="Delivered"&&fields.delivered_date<(meta.history.filter(e=>e.action==="handover").at(-2)?.date||""))throw Error("Check prior handovers.");
    }
    const extras=book?["paper","sheets","cost","expected","engineer","binding"]:["number","issued","submitted","contact","cabinet","rack","folder","return_due"];
    for(const k of extras)meta.details[k]=value(k);
    const m=meta.details;
    if(m.expected)date(m.expected,fields.sent_to_print_date);
    if(m.issued)date(m.issued,"",fields.received_date);
    if(m.return_due)date(m.return_due,fields.received_date);
    if(m.cost&&!/^\d{1,9}(\.\d{1,2})?$/.test(m.cost)||m.sheets&&!/^[1-9]\d{0,4}$/.test(m.sheets))throw Error("Check printing cost and sheet count.");
    if(action==="reprint")m.source=value("source",true);
    m.notes=value("notes",false,1200);
    if(old&&meta.out&&Number(fields.copies||fields.quantity)!==Number(old.copies||old.quantity))throw Error("Quantity is locked after handover.");
    if(old&&meta.out&&(!book&&fields.received_date!==old.received_date||book&&old.sent_to_print_date&&fields.sent_to_print_date!==old.sent_to_print_date))throw Error("Original date is locked after handover.");
    when=fields.sent_to_print_date||fields.received_date||today;
  }else if(action==="ready"){
    if(!book||current!==start)throw Error("Only books in printing can be marked ready.");
    fields.ready_date=when=date(value("date",true),fields.sent_to_print_date||"",today);
    if(meta.noticeVersion===1)meta.language=input.language==="en"?"en":"bn";
    meta.details.collected=value("staff",true);
    status=bookStages[1];
  }else if(action==="handover"){
    if(current!==(book?bookStages[1]:start))throw Error("This item cannot be handed over.");
    const total=Number(fields.copies||fields.quantity);
    amount=Number(value("amount",true));
    if(!Number.isSafeInteger(amount)||amount<1||amount>total-meta.out)throw Error("Check the remaining quantity.");
    const last=meta.history.filter(e=>e.action==="handover").at(-1);
    when=date(value("date",true),last?.date||fields.ready_date||fields.received_date,today);
    recipient=value("recipient",true);staff=value("staff",true);
    meta.out+=amount;
    if(meta.out===total){
      status=book?"Delivered":"Returned";
      if(book)Object.assign(fields,{delivered_date:when,delivered_to:recipient,delivered_by:staff});
      else Object.assign(fields,{returned_date:when,returned_to:recipient});
    }
  }else if(!file)throw Error("Select evidence to upload.");
  const values:Record<string,unknown>=action==="attach"?{}:changes({...fields,status,remarks:meta.details.notes||"",copies:String(fields.copies||""),quantity:String(fields.quantity||"")},book,old);
  if(action==="ready")Object.assign(values,{printing_status:"Collected from Printer",collected_from_printer_date:when,
    printed_date:date(value("printed_date")||when,fields.sent_to_print_date||"",when)});
  if(book&&old&&action==="correct"){
    if(fields.printed_date)values.printed_date=date(fields.printed_date,fields.sent_to_print_date||"",fields.ready_date||today);
    if(fields.collected_from_printer_date)values.collected_from_printer_date=date(fields.collected_from_printer_date,fields.printed_date||fields.sent_to_print_date||"",fields.ready_date||today);
  }
  if(action!=="attach"&&meta.out>0&&meta.out<Number(fields.copies||fields.quantity)){
    status=book?"Partially delivered":"Partially returned";
    values[book?"delivery_status":"return_status"]=status;
  }
  const event:EntryEvent={action,values:{},id:crypto.randomUUID(),at:now,actor,amount,recipient,staff,date:when,reason};
  if(action==="handover")event.signature=signaturePath(input.signature);
  if(old&&!meta.history.length)meta.history.push({...event,id:crypto.randomUUID(),action:"Previous record",actor:old.created_by_text||"Unknown",values:initial,at:old.updated_at,amount:0,recipient:"",staff:"",reason:"",date:old.received_date||old.sent_to_print_date||""});
  delete fields.remarks;
  meta.history.push({...event,action,file,values:{...fields,...meta.details,status}});
  values.remarks=marker+JSON.stringify(meta);
  if(String(values.remarks).length>380000)throw Error("Record history needs archiving. No changes saved.");
  return values;
}

export function collectionAge(r:Fields){
  if(!["Ready for Delivery","Partially delivered"].includes(r.delivery_status)||!r.ready_date)return 0;
  const days=Math.floor((Date.parse(todayBD())-Date.parse(r.ready_date))/86400000);
  return days>=30?30:days>=15?15:days>=7?7:0;
}
export function signaturePath(raw:unknown){
  if(!raw)return "";
  if(typeof raw!=="string"||raw.length>18000||!/^M\d{1,3} \d{1,3}(?:[ML]\d{1,3} \d{1,3})+$/.test(raw)||!raw.includes("L"))
    throw Error("Please clear the signature and sign again.");
  return raw;
}
export function monthRecords(rows:OfficeRow[],month:string,book:boolean){
  return rows.filter(r=>[book?r.sent_to_print_date:r.received_date,r.ready_date,r.delivered_date,r.returned_date,...r.meta.history.filter(e=>e.action==="handover").map(e=>e.date)].some(d=>d?.startsWith(month+"-")));
}
