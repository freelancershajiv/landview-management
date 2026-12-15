import { notFound } from "next/navigation";
import { headers } from "next/headers";
import ReviewWorkspace from "@/components/erp8-review-workspace";
import "../private-theme.css";
import "./review.css";
export const dynamic="force-dynamic";
export const metadata={title:"ERP 8.0 Visual Review",robots:{index:false,follow:false}};
export default async function PreviewPage(){
 const host=(await headers()).get("host")?.toLowerCase();
 if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="erp-8-visual-review"||!host||![process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL].includes(host))notFound();
 return <ReviewWorkspace/>;
}
