export const bookStages = ["In Printing","Ready for Delivery","Delivered"];
export const documentStages = ["Held by LAND VIEW","Returned"];
export type Fields = Record<string,string>;
export function stage(row:Fields, book:boolean) {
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
