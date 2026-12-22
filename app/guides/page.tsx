import type { Metadata } from "next";
import Link from "@/components/public-locale-link";
import { publicRequestLocale } from "@/lib/public-request-locale";
import { knowledgeArticles, knowledgePath } from "@/lib/knowledge-articles";
import { business, jsonLd, siteUrl } from "@/lib/site-info";
import styles from "./knowledge.module.css";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await publicRequestLocale();
  const bn = locale === "bn";
  const url = siteUrl + knowledgePath(undefined,locale);
  const title = bn ? "ভবন নির্মাণ ও প্রকৌশল নির্দেশিকা | LAND VIEW" : "Building Design & Engineering Knowledge Centre | LAND VIEW";
  const description = bn ? "ফেনীতে ভবন পরিকল্পনা, কাঠামোগত নকশা, মাটি পরীক্ষা, ভিত্তি, নির্মাণ ও বাজেটের ব্যবহারিক নির্দেশিকা।" : "Practical building-owner guides on architecture, structural engineering, soil investigation, foundations, construction quality and budgets in Feni.";
  return {title:{absolute:title},description,alternates:{canonical:url,languages:{"en-BD":siteUrl+"/guides","bn-BD":siteUrl+"/bn/guides","x-default":siteUrl+"/guides"}},openGraph:{title,description,url,siteName:business.name,type:"website",locale:bn?"bn_BD":"en_BD"},robots:{index:true,follow:true}};
}

export default async function KnowledgeCentre() {
  const locale = await publicRequestLocale();
  const bn = locale === "bn";
  const url = siteUrl + knowledgePath(undefined,locale);
  const schema = {"@context":"https://schema.org","@type":"CollectionPage",name:bn?"ভবন নির্মাণ ও প্রকৌশল নির্দেশিকা":"LAND VIEW Knowledge Centre",url,inLanguage:bn?"bn-BD":"en-BD",publisher:{"@id":siteUrl+"/#organization"},mainEntity:{"@type":"ItemList",itemListElement:knowledgeArticles.map((a,i)=>({"@type":"ListItem",position:i+1,name:a[locale].title,url:siteUrl+knowledgePath(a.slug,locale)}))}};
  return <div className={styles.page} lang={bn?"bn-BD":"en-BD"}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:jsonLd(schema)}}/>
    <section className={styles.hero}><div className={styles.wrap}>
      <p className={styles.kicker}>LAND VIEW · {bn?"জ্ঞানকেন্দ্র":"KNOWLEDGE CENTRE"}</p>
      <h1>{bn?"জেনে পরিকল্পনা করুন। নিরাপদ নির্মাণের পথে এগিয়ে যান।":"Plan with knowledge. Build with confidence."}</h1>
      <p className={styles.lead}>{bn?"ভবনমালিকদের জন্য স্থাপত্য, প্রকৌশল ও নির্মাণের ব্যবহারিক নির্দেশিকা।":"Clear, practical reading for building owners, from early planning to site supervision. Explore the engineering decisions behind a well-coordinated building."}</p>
      <div className={styles.actions}><Link className={styles.button} href="/contact#project-enquiry">{bn?"প্রকল্পের তথ্য দিয়ে যোগাযোগ করুন":"Send a project enquiry"}</Link><Link href="/services">{bn?"আমাদের সেবাসমূহ":"Explore services"}</Link></div>
    </div></section>
    <section className={styles.wrap} aria-label={bn?"নির্দেশিকা":"Building guides"}>
      <aside className={styles.note}><h2>{bn?"নির্মাণ বাজেট ক্যালকুলেটর":"Construction budget planner"}</h2><Link href="/guides/budget-planner">{bn?"নিজের দর দিয়ে হিসাব করুন":"Calculate using your own rates"} →</Link></aside><div className={styles.grid}>{knowledgeArticles.map(a=><article key={a.slug} className={styles.card}><p className={styles.kicker}>{a.category[locale]}</p><h2><Link href={knowledgePath(a.slug)}>{a[locale].title}</Link></h2><p>{a[locale].summary}</p><Link className={styles.read} href={knowledgePath(a.slug)}>{bn?"বিস্তারিত পড়ুন":"Read the guide"} →</Link></article>)}</div>
      <aside className={styles.note}><h2>{bn?"ফেনীতে ভবন পরিকল্পনার চেকলিস্ট":"Feni building planning checklist"}</h2><p>{bn?"প্রাথমিক তথ্য সংগ্রহ থেকে নকশা ও অনুমোদনের প্রস্তুতি পর্যন্ত আমাদের মূল নির্দেশিকা পড়ুন।":"Our original English-language planning checklist covers site information, design coordination and approval preparation."}</p><a href="/guides/building-design-feni">{bn?"মূল নির্দেশিকা (English)":"Read the original checklist"} →</a></aside>
    </section>
  </div>;
}
