export const billCategories = [
  {key:"engineering",label:"Engineering Bill",name:"Engineering"},
  {key:"other",label:"Other Services Bill",name:"Other Services"},
  {key:"supervision",label:"Supervision Bill",name:"Supervision"},
] as const;
export type BillCategory = typeof billCategories[number];

/** Stable public identifier; underlying invoice/bill IDs remain allocation keys. */
export function masterInvoiceNumber(projectCode:string,category:string):string {
  const code=projectCode.trim().toUpperCase();
  const value=category.trim().toLowerCase();
  const kind=billCategories.find(c=>[c.key,c.name.toLowerCase(),c.label.toLowerCase()].includes(value));
  return /^LV-\d+$/.test(code)&&kind?"INV-"+code+"-"+({engineering:"ENG",other:"OTH",supervision:"SUP"}[kind.key]):"—";
}
