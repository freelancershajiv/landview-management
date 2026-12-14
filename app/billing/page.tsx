import Workspace from "./workspace";
export const dynamic="force-dynamic";
export const metadata={title:"Billing | LAND VIEW",robots:{index:false,follow:false}};
export default function BillingPage(){return <Workspace live={process.env.VERCEL_ENV==="production"}/>;}
