export const billCategories = [
  {key:"engineering",label:"Engineering Bill",name:"Engineering"},
  {key:"other",label:"Other Services Bill",name:"Other Services"},
  {key:"supervision",label:"Supervision Bill",name:"Supervision"},
] as const;
export type BillCategory = typeof billCategories[number];
