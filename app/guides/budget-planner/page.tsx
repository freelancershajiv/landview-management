import type { Metadata } from "next";
import { publicRequestLocale } from "@/lib/public-request-locale";
import Planner from "./planner";
export async function generateMetadata():Promise<Metadata>{
 const bn=(await publicRequestLocale())==="bn";
 const root="https://www.landview.com.bd",path="/guides/budget-planner";
 return {title:bn?"নির্মাণ বাজেট পরিকল্পনা":"Construction budget planner in Feni",description:bn?"নিজস্ব দর দিয়ে প্রাথমিক নির্মাণ বাজেট হিসাব করুন।":"Estimate a preliminary construction budget using your own rates and scope.",alternates:{canonical:root+(bn?"/bn":"")+path,languages:{"en-BD":root+path,"bn-BD":root+"/bn"+path,"x-default":root+path}}};
}
export default async function Page(){return <Planner bn={(await publicRequestLocale())==="bn"}/>;}
