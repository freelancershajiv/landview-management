export type PublicLocale = "en" | "bn";

const home = { href: "/#home", en: "Home", bn: "হোম" };
const services = { href: "/services", en: "Services", bn: "সেবাসমূহ" };
const projects = { href: "/projects", en: "Projects", bn: "প্রকল্প" };
const projectMap = { href: "/projects/map", en: "Project Map", bn: "প্রকল্পের মানচিত্র" };
const about = { href: "/#about", en: "About Us", bn: "আমাদের সম্পর্কে" };
const team = { href: "/team", en: "Our Team", bn: "আমাদের টিম" };
const contact = { href: "/contact", en: "Contact", bn: "যোগাযোগ" };

export const publicNavigation = [home, services, projects, projectMap, about, team, contact];
export const footerGroups = [
  { en: "The Firm", bn: "প্রতিষ্ঠান", links: [
    about,
    team,
    { href: "/feni", en: "Feni Office", bn: "ফেনী অফিস" },
    { href: "/accreditations", en: "Licenses & Credentials", bn: "লাইসেন্স ও স্বীকৃতি" },
  ] },
  { en: "Our Work", bn: "আমাদের কাজ", links: [
    services, projects,
    { href: "/case-studies", en: "Case Studies", bn: "প্রকল্প পর্যালোচনা" },
    { href: "/guides/budget-planner", en: "Budget Planner", bn: "বাজেট পরিকল্পনা" },
    { href: "/guides", en: "Knowledge Centre", bn: "জ্ঞানকেন্দ্র" },
    { href: "/guides/building-design-feni", en: "Building Planning Guide", bn: "ভবন পরিকল্পনা নির্দেশিকা" },
    projectMap,
  ] },
];

export function publicHref(href: string, locale: PublicLocale) {
  if (locale === "en") return href;
  if (/^\/(?:$|[?#])/.test(href)) return "/bn" + href.slice(1);
  return /^\/(?:services|projects|team|contact|accreditations|feni|guides|case-studies)(?:[/?#]|$)/.test(href)
    ? "/bn" + href : href;
}
