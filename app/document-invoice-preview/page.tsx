import type { Metadata } from "next";
import { notFound } from "next/navigation";
import InvoiceExportSample from "./sample";
export const metadata: Metadata = { title:"Actual A4 invoice generator preview", robots:{index:false,follow:false} };
export default function Page(){
  if(process.env.VERCEL_ENV === "production") notFound();
  return <InvoiceExportSample/>;
}
