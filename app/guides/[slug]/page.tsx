import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/public-locale-link";
import { publicRequestLocale } from "@/lib/public-request-locale";
import { getKnowledgeArticle, knowledgeArticles, knowledgePath, knowledgeReference } from "@/lib/knowledge-articles";
import { business, jsonLd, siteUrl } from "@/lib/site-info";
import styles from "../knowledge.module.css";

type Props={params:Promise<{slug:string}>};
export function generateStaticParams(){return knowledgeArticles.map(a=>({slug:a.slug}));}
export async function generateMetadata({params}:Props):Promise<Metadata>{
 const {slug}=await params;
 const article=getKnowledgeArticle(slug);
 if(!article)return {};
 const locale=await publicRequestLocale(),copy=article[locale];
 const url=siteUrl+knowledgePath(slug,locale);
 return {title:copy.title,description:copy.summary,alternates:{canonical:url,languages:{"en-BD":siteUrl+knowledgePath(slug),"bn-BD":siteUrl+knowledgePath(slug,"bn"),"x-default":siteUrl+knowledgePath(slug)}},openGraph:{type:"article",title:copy.title,description:copy.summary,url,siteName:business.name,locale:locale==="bn"?"bn_BD":"en_BD"},robots:{index:true,follow:true}};
}

export default async function ArticlePage({params}:Props){
 const {slug}=await params;
 const article=getKnowledgeArticle(slug);
 if(!article)notFound();
 const locale=await publicRequestLocale(),bn=locale==="bn",copy=article[locale];
 const url=siteUrl+knowledgePath(slug,locale);
 const schema={"@context":"https://schema.org","@graph":[{"@type":"Article","@id":url+"#article",headline:copy.title,description:copy.summary,mainEntityOfPage:url,inLanguage:bn?"bn-BD":"en-BD",author:{"@type":"Organization","@id":siteUrl+"/#organization",name:business.name},publisher:{"@id":siteUrl+"/#organization"},"citation":knowledgeReference},{"@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:bn?"হোম":"Home",item:siteUrl+(bn?"/bn":"")},{"@type":"ListItem",position:2,name:bn?"জ্ঞানকেন্দ্র":"Knowledge Centre",item:siteUrl+knowledgePath(undefined,locale)},{"@type":"ListItem",position:3,name:copy.title,item:url}]}]};
 return <article className={styles.page} lang={bn?"bn-BD":"en-BD"}>
   <script type="application/ld+json" dangerouslySetInnerHTML={{__html:jsonLd(schema)}}/>
   <header className={styles.hero}><div className={styles.wrap}>
     <nav className={styles.crumb} aria-label={bn?"পৃষ্ঠা পথ":"Breadcrumb"}><Link href="/">{bn?"হোম":"Home"}</Link> / <Link href="/guides">{bn?"জ্ঞানকেন্দ্র":"Knowledge Centre"}</Link></nav>
     <p className={styles.kicker}>{article.category[locale]}</p><h1>{copy.title}</h1><p className={styles.lead}>{copy.summary}</p>
     <p className={styles.byline}>{bn?"প্রকাশনা":"Published by"} · {business.name}</p>
   </div></header>
   <div className={styles.wrap}><div className={styles.reading}>
     {copy.sections.map((section,i)=><section className={styles.section} key={i}><p className={styles.kicker}>{String(i+1).padStart(2,"0")}</p><h2>{section.heading}</h2><p>{section.text}</p></section>)}
     <aside className={styles.note}><h2>{bn?"গুরুত্বপূর্ণ নির্দেশনা":"Important context"}</h2><p>{bn?"এই লেখা সাধারণ শিক্ষামূলক তথ্য। নির্দিষ্ট ভবনের জন্য যোগ্য প্রকৌশলীর নকশা, প্রযোজ্য বিধিমালা ও পেশাদার পর্যালোচনা প্রয়োজন।":"This is general educational information, not a project-specific design or approval. Obtain qualified professional advice and verify applicable requirements before construction."}</p><a href={knowledgeReference} target="_blank" rel="noopener noreferrer">{bn?"বাংলাদেশ ন্যাশনাল বিল্ডিং কোড (সরকারি গেজেট)":"Bangladesh National Building Code — official gazette"}</a></aside>
     <div className={styles.actions}><Link className={styles.button} href="/contact#project-enquiry">{bn?"প্রকল্পের তথ্য দিয়ে যোগাযোগ করুন":"Send a project enquiry"}</Link><Link href={"/services/"+article.service}>{bn?"সংশ্লিষ্ট সেবা":"Related LAND VIEW service"}</Link><Link href="/guides">{bn?"সব নির্দেশিকা":"All guides"}</Link></div>
     <section className={styles.section}><h2>{bn?"আরও পড়ুন":"Continue reading"}</h2><ul className={styles.related}>{knowledgeArticles.filter(a=>a.slug!==slug).slice(0,3).map(a=><li key={a.slug}><Link href={knowledgePath(a.slug)}>{a[locale].title}</Link></li>)}</ul></section>
   </div></div>
 </article>;
}
