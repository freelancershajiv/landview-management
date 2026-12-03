import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/public-locale-link";
import { getPublicTeamForSeo, normalizePublicTeamImageUrl } from "@/lib/public-team-server";
import { business, jsonLd, siteUrl } from "@/lib/site-info";
import "../team-v2.css";

export const dynamic = "force-dynamic";

const profiles: Record<string, { name: string; names: string[] }> = {
  "jamal-ahmed-bhuiyan": { name: "Engr. Jamal Ahmed Bhuiyan (Rony)", names: ["jamal ahmed bhuiyan", "jamal ahmed bhuiyan rony", "jamal ahamed bhuiyan", "jamal ahamed bhuiyan rony"] },
  "borhan-uddin": { name: "Engr. Borhan Uddin", names: ["borhan uddin"] },
};

function normalizedName(value?: string) {
  return (value || "").toLowerCase().replace(/^(?:(?:engr|eng|engineer|arch|architect)\.?\s+)+/i, "").replace(/[^a-z0-9]+/g, " ").trim();
}

async function resolveProfile(slug: string) {
  const profile = Object.hasOwn(profiles, slug) ? profiles[slug] : undefined;
  if (!profile) return null;
  const team = await getPublicTeamForSeo();
  const matches = team.filter(member => profile.names.includes(normalizedName(member.name)));
  if (matches.length !== 1) return null;
  const member = matches[0];
  const position = (member.position || member.designation || member.title || "").trim();
  const details = (member.bio || "").split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("__POSITION__:"));
  return { profile, member, position, details, image: normalizePublicTeamImageUrl(member.photoUrl, "w1600") };
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const result = await resolveProfile(slug);
  if (!result) return { title: "Team profile unavailable | LAND VIEW", robots: { index: false, follow: false } };
  const { profile, position, image } = result;
  const title = profile.name + " | LAND VIEW";
  const description = [profile.name, position, "Official public professional profile at LAND VIEW, Feni."].filter(Boolean).join(" — ");
  return {
    title, description,
    alternates: { canonical: "/team/" + slug },
    openGraph: { type: "profile", title, description, url: siteUrl + "/team/" + slug, siteName: business.name, ...(image ? { images: [image] } : {}) },
    twitter: { card: "summary", title, description },
  };
}

export default async function IndividualTeamPage({ params }: Props) {
  const { slug } = await params;
  if (!Object.hasOwn(profiles, slug)) notFound();
  const result = await resolveProfile(slug);
  if (!result) return <div className="team-v2 public-site">
    <section className="tv2-directory"><div className="tv2-container"><h1>Public profile unavailable</h1>
      <p>This profile is not currently available in the public team directory. Please contact LAND VIEW to verify representation.</p>
      <div className="tv2-card-actions"><Link href="/team">Back to Team</Link><Link href="/contact">Contact the Office</Link></div>
    </div></section>
  </div>;
  const { profile, member, position, details, image } = result;
  const url = siteUrl + "/team/" + slug;
  const schema = { "@context": "https://schema.org", "@type": "Person", "@id": url + "#person", name: profile.name, url, jobTitle: position || undefined, image: image || undefined, worksFor: { "@id": siteUrl + "/#organization" } };
  return <div className="team-v2 public-site">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />
    <section className="tv2-hero"><div className="tv2-container">
      <nav aria-label="Breadcrumb" className="tv2-card-actions" style={{paddingTop: 0, marginBottom: 24}}><Link href="/">LAND VIEW</Link><Link href="/team">Team</Link></nav>
      <span className="tv2-kicker">LAND VIEW · OFFICIAL PUBLIC TEAM PROFILE</span>
      <h1 style={{fontSize:"clamp(32px,5vw,64px)", overflowWrap:"anywhere"}}>{profile.name}</h1>
      {position ? <p style={{marginTop:16}}>{position}</p> : null}
    </div></section>
    <section className="tv2-discipline"><div className="tv2-container"><div className="tv2-discipline-layout solo"><article className="tv2-lead-card">
      <div className="tv2-lead-photo-wrap">
        {image ? <img className="tv2-photo" src={image} alt={profile.name} /> : <div className="tv2-photo-fallback">LV</div>}
        <span className="tv2-profile-index">PUBLIC TEAM DIRECTORY</span>
      </div>
      <div className="tv2-profile-copy">
        <div className="tv2-profile-heading"><h3>{profile.name}</h3>{position ? <p className="tv2-position">{position}</p> : null}{member.department ? <p className="tv2-department">{member.department}</p> : null}</div>
        <div className="tv2-block"><span className="tv2-label">Directory status</span><p>Currently listed in the official LAND VIEW public team directory.</p></div>
        {details.length ? <div className="tv2-block"><span className="tv2-label">Qualifications &amp; professional details</span><div className="tv2-lines">{details.map((line,index) => <span key={index}>{line}</span>)}</div></div> : null}
        <div className="tv2-block"><span className="tv2-label">Official office contact</span><div className="tv2-lines"><a href="tel:+8801902500400">+88 01902 500 400</a><a href={"mailto:" + business.email}>{business.email}</a></div></div>
        <div className="tv2-card-actions"><Link href="/contact">Contact LAND VIEW</Link><Link href="/team">View Team</Link><Link href="/projects">View Projects</Link></div>
      </div>
    </article></div></div></section>
  </div>;
}
