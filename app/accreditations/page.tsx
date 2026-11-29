import PublicHeader from "@/components/public-header";
import CompliancePublic from "@/components/compliance-public";
import {publicCredential,samples,type PublicCredential} from "@/lib/compliance";
import {selectRows} from "@/lib/supabase-data";
export const dynamic="force-dynamic";
export const metadata={title:"Licenses & Accreditations",description:"LAND VIEW professional credentials and approved company registrations.",alternates:{canonical:"/accreditations"}};
export default async function Page(){const demo=process.env.VERCEL_ENV==="preview";let rows:PublicCredential[]=[];let unavailable=false;if(demo)rows=samples.filter(x=>x.public_display).map(publicCredential);else try{rows=await selectRows("compliance_public_credentials",{select:"id,title,title_bn,authority,authority_bn,category,registration_number,issued_on,expires_on,verification_url,has_public_image",order:"title:asc",limit:500}) as PublicCredential[];}catch{unavailable=true;}return <main className="public-site credentials-page"><PublicHeader/><CompliancePublic rows={rows} demo={demo} unavailable={unavailable}/></main>;}
