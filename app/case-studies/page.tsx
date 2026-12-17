import type { Metadata } from "next";
import Link from "@/components/public-locale-link";
import { getPublicCaseStudies } from "@/lib/public-case-studies-server";
import { getPublicTestimonials } from "@/lib/public-testimonials-server";
import { getWebsiteContent } from "@/lib/website-content-server";
import { jsonLd, siteUrl } from "@/lib/site-info";
import { publicRequestLocale } from "@/lib/public-request-locale";
import { districtLabel, groupPublicCaseStudies } from "@/lib/public-case-study-groups.mjs";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "Building Design Case Studies in Feni | LAND VIEW" },
  description: "Explore published LAND VIEW residential and commercial design case studies in Feni and across Bangladesh, with project location, design scope and construction-stage details.",
  alternates: { canonical: "/case-studies" },
  openGraph: {
    title: "LAND VIEW Project Case Studies",
    description: "Selected architecture and engineering work from LAND VIEW Architects & Engineers.",
    url: `${siteUrl}/case-studies`,
  },
  twitter: {
    title: "LAND VIEW Project Case Studies",
    description: "Selected architecture and engineering work from LAND VIEW Architects & Engineers.",
  },
};

function projectHref(id?: string) {
  return id ? `/projects/${encodeURIComponent(id)}` : "/projects";
}

export default async function CaseStudiesPage() {
  const [studies, allTestimonials, websiteContent, locale] = await Promise.all([getPublicCaseStudies(), getPublicTestimonials(), getWebsiteContent(), publicRequestLocale()]);
  const groupedStudies = groupPublicCaseStudies(studies);
  const t = (en: string, bn: string) => locale === "bn" ? bn : en;
  const testimonials = websiteContent.homepage.sections.testimonials ? allTestimonials : [];
  const serviceCount = new Set(studies.flatMap((study) => study.services || [])).size;
  const locations = new Set(studies.map((study) => study.district || study.location || "").filter(Boolean)).size;
  const whatsappText = t("Hello LAND VIEW, I reviewed your project case studies and would like to discuss a building project.", "LAND VIEW, আপনাদের প্রকল্প পর্যালোচনা দেখেছি। একটি ভবন প্রকল্প নিয়ে আলোচনা করতে চাই।");
  const whatsappUrl = `https://wa.me/${websiteContent.general.whatsappPhone.replace(/\D/g, "")}?text=${encodeURIComponent(whatsappText)}`;

  const schema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${siteUrl}/case-studies#page`,
    url: `${siteUrl}/case-studies`,
    name: "LAND VIEW Project Case Studies",
    about: { "@id": `${siteUrl}/#organization` },
    mainEntity: {
      "@type": "ItemList",
      itemListElement: groupedStudies.flatMap((group) => group.studies).map((study, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: `${siteUrl}${projectHref(study.projectId)}`,
        name: study.title || study.projectId,
      })),
    },
  };

  return <div className={styles.page}>

    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />

    <section className={styles.hero}>
      <div className={`${styles.container} ${styles.heroGrid}`}>
        <div>
          <span className={styles.kicker}>{t("SELECTED PROJECT STORIES · LAND VIEW", "নির্বাচিত প্রকল্পের গল্প · LAND VIEW")}</span>
          <h1>{t("Real projects. Real scope. Clear technical context.", "বাস্তব প্রকল্প। সুস্পষ্ট কাজের পরিধি ও কারিগরি প্রেক্ষাপট।")}</h1>
          <p>{t("These case studies are drawn from LAND VIEW projects that have been deliberately featured in the public portfolio. Each study uses the project information maintained by our team—location, project stage, services, drawings and imagery—rather than generic marketing examples.", "এই পর্যালোচনাগুলো LAND VIEW-এর প্রকাশের জন্য নির্বাচিত প্রকল্প থেকে নেওয়া। সাধারণ প্রচারণামূলক উদাহরণের পরিবর্তে প্রতিটি পর্যালোচনায় প্রকল্পের প্রকাশিত অবস্থান, পর্যায়, সেবা, নকশা ও ছবি ব্যবহৃত হয়েছে।")}</p>
        </div>
        <div className={styles.heroStats}>
          <div><strong>{studies.length}</strong><span>{t("Curated case studies", "নির্বাচিত প্রকল্প পর্যালোচনা")}</span></div>
          <div><strong>{serviceCount}</strong><span>{t("Services represented", "প্রদর্শিত সেবা")}</span></div>
          <div><strong>{locations}</strong><span>{t("Locations represented", "প্রদর্শিত অবস্থান")}</span></div>
          <div><strong>{testimonials.length}</strong><span>{t("Published testimonials", "প্রকাশিত গ্রাহক মতামত")}</span></div>
        </div>
      </div>
    </section>

    <section className={styles.section}>
      <div className={styles.container}>
        <div className={styles.sectionHead}>
          <div><span className={styles.kicker}>{t("FEATURED CASE STUDIES", "নির্বাচিত প্রকল্প পর্যালোচনা")}</span><h2>{t("From project requirement to coordinated delivery.", "প্রকল্পের প্রয়োজন থেকে সমন্বিত বাস্তবায়ন পর্যন্ত।")}</h2></div>
          <p>{t("Featured projects are controlled from LAND VIEW's Public Portfolio admin area, so this page stays aligned with the projects the team has intentionally selected for public presentation.", "শুধু LAND VIEW-এর প্রকাশের জন্য নির্বাচিত প্রকল্প এখানে প্রদর্শিত হয়।")}</p>
        </div>

        {studies.length ? <div>
          <p className={styles.districtIntro}>{t("Browse featured projects by published district.", "প্রকাশিত জেলা অনুযায়ী নির্বাচিত প্রকল্প দেখুন।")}</p>
          {groupedStudies.map((group) => <section key={group.key === null ? "missing" : `district:${group.key}`} className={styles.districtGroup}>
            <h3 className={styles.districtTitle}>{districtLabel(group, locale)} ({group.studies.length.toLocaleString(locale === "bn" ? "bn-BD" : "en-BD")})</h3>
            <div className={styles.studies}>
              {group.studies.map((study) => {
            const meta = [study.category, study.currentStage, study.stories ? `${study.stories} ${t("Storey", "তলা")}` : "", study.area, study.completionYear].filter(Boolean);
            return <article className={styles.study} key={study.projectId}>
              {study.coverImageUrl
                ? <div className={styles.image} style={{ backgroundImage: `url(${study.coverImageUrl})` }} role="img" aria-label={`${study.title || study.projectId} project`} />
                : <div className={styles.imageFallback}>LAND VIEW</div>}
              <div className={styles.copy}>
                <div className={styles.meta}>{meta.map((item) => <span key={String(item)}>{item}</span>)}</div>
                <h4>{study.title || study.projectId}</h4>
                <div className={styles.id}>{study.projectId}{study.location ? ` · ${study.location}` : ""}</div>
                <p className={styles.description}>{study.description || t("Open the full public project record for available project details, services and imagery.", "প্রকাশিত প্রকল্পের বিস্তারিত তথ্য, সেবা ও ছবি দেখতে সম্পূর্ণ প্রকল্প খুলুন।")}</p>
                {study.services?.length ? <div className={styles.scope}><strong>{t("LAND VIEW scope", "LAND VIEW-এর কাজের পরিধি")}</strong><div className={styles.services}>{study.services.map((service) => <span className={styles.service} key={service}>{service}</span>)}</div></div> : null}
                <div className={styles.actions}>
                  <Link className={styles.button} href={projectHref(study.projectId)}>{t("Open Full Project", "সম্পূর্ণ প্রকল্প দেখুন")}</Link>
                  {study.mapEnabled ? <Link className={`${styles.button} ${styles.secondary}`} href="/projects/map">{t("View on Project Map", "প্রকল্প মানচিত্রে দেখুন")}</Link> : null}
                </div>
              </div>
            </article>;
          })}
            </div>
          </section>)}
        </div> : <div className={styles.empty}>{t("No featured public case studies are currently available. Explore the public project portfolio for other published work.", "বর্তমানে কোনো নির্বাচিত প্রকাশিত প্রকল্প পর্যালোচনা নেই। অন্যান্য প্রকাশিত কাজ দেখতে প্রকল্প তালিকা দেখুন।")}</div>}
      </div>
    </section>

    {testimonials.length ? <section className={`${styles.section} ${styles.sectionAlt}`}>
      <div className={styles.container}>
        <div className={styles.sectionHead}>
          <div><span className={styles.kicker}>{t("CLIENT FEEDBACK", "গ্রাহকের মতামত")}</span><h2>{t("Published feedback from LAND VIEW clients.", "LAND VIEW গ্রাহকদের প্রকাশিত মতামত।")}</h2></div>
          <p>{t("Only testimonials explicitly entered and published by LAND VIEW are shown here. We do not generate or infer client reviews.", "শুধু LAND VIEW কর্তৃক প্রকাশিত গ্রাহক মতামত এখানে দেখানো হয়। আমরা গ্রাহকের মতামত তৈরি বা অনুমান করি না।")}</p>
        </div>
        <div className={styles.testimonials}>
          {testimonials.map((item) => <article className={styles.quote} key={item.id}>
            <span className={styles.quoteMark}>“</span>
            <blockquote>{item.quote}</blockquote>
            <footer><strong>{item.clientName}</strong><span>{[item.clientRole, item.projectCode, item.location, item.serviceLabel].filter(Boolean).join(" · ")}</span></footer>
          </article>)}
        </div>
      </div>
    </section> : null}

    <section className={styles.cta}>
      <div className={`${styles.container} ${styles.ctaInner}`}>
        <div><span className={styles.kicker}>{t("START YOUR PROJECT", "প্রকল্প শুরু করুন")}</span><h2>{t("Have a site or building requirement of your own?", "আপনার নিজস্ব জমি বা ভবনের পরিকল্পনা আছে?")}</h2><p>{t("Share the location, proposed building use, number of floors and services you need. LAND VIEW can then help define the appropriate design and engineering scope.", "অবস্থান, প্রস্তাবিত ভবনের ব্যবহার, তলার সংখ্যা ও প্রয়োজনীয় সেবাগুলো জানান। LAND VIEW উপযুক্ত নকশা ও প্রকৌশল সেবার পরিধি নির্ধারণে সহায়তা করতে পারে।")}</p></div>
        <div className={styles.ctaActions}><a className={styles.button} href={whatsappUrl} target="_blank" rel="noopener noreferrer">{t("Discuss on WhatsApp", "WhatsApp-এ আলোচনা করুন")}</a><Link className={`${styles.button} ${styles.secondary}`} href="/contact">{t("Project Enquiry", "প্রকল্প সম্পর্কে যোগাযোগ")}</Link><Link className={`${styles.button} ${styles.secondary}`} href="/projects">{t("All Projects", "সব প্রকল্প")}</Link></div>
      </div>
    </section>
  </div>;
}
