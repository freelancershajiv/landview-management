import type { Metadata } from "next";
import Link from "@/components/public-locale-link";
import PublicProjectListPaginated from "@/components/public-project-list-paginated";
import PublicProjectSlideshow from "@/components/public-project-slideshow";
import { getPublicProjectsForSeo } from "@/lib/public-projects-server";
import "./projects-v2.css";
import "./case-studies-link.css";
import "./slideshow.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "Building Design Projects in Feni & Bangladesh | LAND VIEW" },
  description: "Explore LAND VIEW architectural and structural design projects in Feni and across Bangladesh, with public project photos, locations, building details and consultancy services.",
  alternates: { canonical: "/projects" },
  openGraph: {
    title: "LAND VIEW Building Design Projects in Feni & Bangladesh",
    description: "Explore selected public architecture, engineering and construction-stage projects from LAND VIEW Engineers & Architects.",
    url: "https://www.landview.com.bd/projects",
    type: "website",
  },
};

export default async function ProjectsPage() {
  const projects = await getPublicProjectsForSeo();
  const hasMappedProjects = projects.some((project) => project.mapEnabled === true);

  return <>
    <PublicProjectListPaginated initialProjects={projects} />
    <PublicProjectSlideshow projects={projects} />
    <Link className="pv2-map-fab pv2-case-fab" href="/case-studies" aria-label="Open selected LAND VIEW project case studies"><span aria-hidden="true">◆</span> Case Studies</Link>
    {hasMappedProjects && <Link className="pv2-map-fab" href="/projects/map" aria-label="Open interactive project map"><span aria-hidden="true">⌖</span> Project Map</Link>}
  </>;
}
