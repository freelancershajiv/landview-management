import { publicRequestLocale } from "@/lib/public-request-locale";
import type { ReactNode } from "react";
import { getWebsiteContent } from "@/lib/website-content-server";
import PublicSiteShell from "@/components/public-site-shell";

export default async function PublicSectionLayout({ children }: { children: ReactNode }) {
  return <PublicSiteShell locale={await publicRequestLocale()} content={await getWebsiteContent()}>{children}</PublicSiteShell>;
}
