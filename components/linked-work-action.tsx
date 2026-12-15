import Link from "next/link";
import { workScope } from "@/lib/work-task-links";

// Retain project context without linking to the retired standalone To-Do board.
export default function LinkedWorkAction({ projectCode }: { projectCode: unknown; title: string; source?: string; label?: string }) {
  const scope = workScope("project", projectCode);
  if (!scope) return null;
  return <Link href={"/admin/projects/" + encodeURIComponent(scope.code) + "?tab=workflow"} style={{color:"var(--lv-brand-text)",fontSize:12,textDecoration:"underline"}}>Project workflow</Link>;
}
