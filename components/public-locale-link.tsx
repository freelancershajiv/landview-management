"use client";

import Link from "next/link";
import { createContext, useContext, type ComponentProps } from "react";
import { publicHref, type PublicLocale } from "@/lib/public-navigation";

export const PublicLocaleContext = createContext<PublicLocale>("en");

export default function PublicLocaleLink({ href, ...props }: ComponentProps<typeof Link>) {
  const locale = useContext(PublicLocaleContext);
  return <Link {...props} href={typeof href === "string" ? publicHref(href, locale) : href} />;
}
