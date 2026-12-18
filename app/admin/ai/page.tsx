import { requirePortalSession } from "@/lib/server-auth";
import CodeDesk from "./code-desk";

export default async function AdminAIPage() {
  await requirePortalSession(["admin"]);
  return <CodeDesk />;
}
