import { requirePortalCapability } from "@/lib/server-auth";

export default async function SecurityControlLayout({ children }: { children: React.ReactNode }) {
  await requirePortalCapability("security.manage");
  return children;
}
