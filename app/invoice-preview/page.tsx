import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {invoicePreviewHost} from "@/lib/invoice-preview-host";
import Demo from "./demo";
export const metadata={title:"LAND VIEW · Billing preview",robots:{index:false,follow:false}};
export default async function Page(){
  if(!invoicePreviewHost((await headers()).get("host")))notFound();
  return <Demo/>;
}
