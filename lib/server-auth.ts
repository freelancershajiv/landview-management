import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { access, d1 } from "@/lib/d1-server";
import { hasCapability, type Capability } from "@/lib/permissions";

export type PortalRole = "admin" | "manager" | "employee" | "client";
type SessionUser = {role?:string; Role?:string; [key:string]:unknown};

function redirectForRole(role:PortalRole):never {
  if (role === "employee" || role === "client") redirect("/billing");
  if (role === "admin" || role === "manager") redirect("/admin");
  redirect("/login");
}

const sessionUser=cache(async():Promise<SessionUser|null>=>{
  const accessToken=(await cookies()).get(access)?.value;
  if (!accessToken) return null;
  try {
    const result=await d1("getUser",{accessToken});
    return result.authenticated ? result.user : null;
  } catch(error) {
    if ([400,401,403].includes(Number((error as {status?:number})?.status)))return null;
    throw error;
  }
});

export async function requirePortalSession(allowedRoles: PortalRole[]) {
  const user=await sessionUser();
  if(!user)redirect("/login");
  const role=String(user.role||user.Role||"").toLowerCase() as PortalRole;
  if(!allowedRoles.includes(role))redirectForRole(role);
  return {user,role};
}

export async function requirePortalCapability(capability: Capability) {
  const session = await requirePortalSession(["admin", "manager", "employee", "client"]);
  if (!hasCapability(session.user, capability)) redirectForRole(session.role);
  return session;
}
