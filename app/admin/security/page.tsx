import Link from "next/link";
import {requirePortalSession} from "@/lib/server-auth";

export default async function SecurityPage(){
  const {user}=await requirePortalSession(["admin"]);
  const account=user as Record<string,unknown>;
  return <section className="lvb-card">
    <h1>Current session</h1>
    <p>Signed in as {String(account.name||account.Name||account.userId||"Administrator")} on this browser.</p>
    <p>Use Sign out in the navigation menu to end this session. Remote device history and termination are unavailable on Cloudflare.</p>
    <Link href="/admin/account">My Account</Link>
  </section>;
}
