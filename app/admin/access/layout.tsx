import { requirePortalCapability } from "@/lib/server-auth";

export default async function AccessControlLayout({ children }: { children: React.ReactNode }) {
  await requirePortalCapability("access.manage");
  return children;
}
