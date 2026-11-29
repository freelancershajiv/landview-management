import type { ReactNode } from "react";
import { getWebsiteContent } from "@/lib/website-content-server";
import PublicSiteShell from "@/components/public-site-shell";

export default async function PublicSectionLayout({ children }: { children: ReactNode }) {
  return <PublicSiteShell content={await getWebsiteContent()}>{children}</PublicSiteShell>;
}
