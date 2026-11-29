export type PublicLocale = "en" | "bn";

export const publicNavigation = [
  { href: "/#home", en: "Home", bn: "হোম" },
  { href: "/#about", en: "About Us", bn: "আমাদের সম্পর্কে" },
  { href: "/accreditations", en: "Credentials", bn: "পেশাগত স্বীকৃতি" },
  { href: "/services", en: "Services", bn: "সেবাসমূহ" },
  { href: "/projects", en: "Projects", bn: "প্রকল্প" },
  { href: "/projects/map", en: "Map", bn: "মানচিত্র" },
  { href: "/team", en: "Team", bn: "টিম" },
  { href: "/feni", en: "Feni Office", bn: "ফেনি অফিস" },
  { href: "/contact", en: "Contact", bn: "যোগাযোগ" },
] as const;

export function publicHref(href: string, locale: PublicLocale) {
  return locale === "bn" && href.startsWith("/#") ? "/bn" + href.slice(1) : href;
}
