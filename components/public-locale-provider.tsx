"use client";
import type { ReactNode } from "react";
import type { PublicLocale } from "@/lib/public-navigation";
import { PublicLocaleContext } from "./public-locale-link";

export default function PublicLocaleProvider({locale, children}: {locale: PublicLocale; children: ReactNode}) {
  return <PublicLocaleContext.Provider value={locale}>{children}</PublicLocaleContext.Provider>;
}
