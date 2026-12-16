import type { MetadataRoute } from "next";
import { knowledgeArticles, knowledgePath } from "@/lib/knowledge-articles";
import { publicServices } from "@/lib/public-services";
import { DEVELOPER_PROFILE_PATH } from "@/lib/developer-credit";

const baseUrl = "https://www.landview.com.bd";

// Always-available core sitemap, independent of the projects database.
export default function sitemap(): MetadataRoute.Sitemap {
  const serviceEntries: MetadataRoute.Sitemap = publicServices.map((service) => ({
    url: `${baseUrl}/services/${service.slug}`,
    changeFrequency: "monthly" as const,
    priority: 0.8,
  }));

  return [
    { url: baseUrl, changeFrequency: "weekly", priority: 1 },
    { url: `${baseUrl}/bn`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${baseUrl}/feni`, changeFrequency: "monthly", priority: 0.95 },
    { url: `${baseUrl}/guides/building-design-feni`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${baseUrl}/services`, changeFrequency: "monthly", priority: 0.9 },
    ...serviceEntries,
    ...["/guides/budget-planner","/bn/guides/budget-planner"].map(path=>({url:baseUrl+path,changeFrequency:"monthly" as const,priority:0.8})),
    ...(["en", "bn"] as const).flatMap(locale => [knowledgePath(undefined, locale), ...knowledgeArticles.map(article => knowledgePath(article.slug, locale))].map(path => ({url: `${baseUrl}${path}`, changeFrequency: "monthly" as const, priority: 0.75}))),
    { url: `${baseUrl}/contact`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${baseUrl}/accreditations`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/team`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${baseUrl}${DEVELOPER_PROFILE_PATH}`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/projects`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${baseUrl}/projects/map`, changeFrequency: "weekly", priority: 0.75 },
    { url: `${baseUrl}/case-studies`, changeFrequency: "monthly", priority: 0.85 },
  ];
}
