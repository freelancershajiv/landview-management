import { headers } from "next/headers";
import type { PublicLocale } from "./public-navigation";

export async function publicRequestLocale(): Promise<PublicLocale> {
  return (await headers()).get("x-public-language") === "bn" ? "bn" : "en";
}
