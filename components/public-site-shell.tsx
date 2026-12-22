import { officeAddress } from "@/lib/site-info";
import Link from "@/components/public-locale-link";
import PublicLocaleProvider from "@/components/public-locale-provider";
import type { ReactNode } from "react";
import PublicHeader from "@/components/public-header";
import { publicHref, footerGroups, type PublicLocale } from "@/lib/public-navigation";
import { banglaPublicCopy } from "@/lib/public-home-bangla";
import type { WebsiteContentSettings } from "@/lib/website-content";
import "./public-site-shell.css";

type Props = {
  children: ReactNode;
  content: WebsiteContentSettings;
  locale?: PublicLocale;
};

export default function PublicSiteShell({ children, content, locale = "en" }: Props) {
  const bn = locale === "bn";
  return (
    <PublicLocaleProvider locale={locale}><div className="public-site-shell" lang={bn ? "bn-BD" : "en-BD"}>
      <a className="public-skip" href="#main-content">{bn ? "মূল বিষয়বস্তুতে যান" : "Skip to main content"}</a>
      <PublicHeader locale={locale} />
      <main id="main-content" tabIndex={-1}>{children}</main>
      <footer className="public-site-footer">
        <div className="public-footer-inner">
          <Link className="public-footer-brand" href={publicHref("/#home", locale)}>
            <img src="/land-view-logo.svg" width="48" height="48" alt="" />
            <span><strong>{content.general.alternateName}</strong><small>{bn ? "ইঞ্জিনিয়ার্স অ্যান্ড আর্কিটেক্টস" : "ENGINEERS & ARCHITECTS"}</small></span>
          </Link>
          <nav className="public-footer-directory" aria-label={bn ? "ফুটার নেভিগেশন" : "Footer navigation"}>
            {footerGroups.map(group => (
              <div key={group.en}>
                <h2>{group[locale]}</h2>
                {group.links.map(item => <Link key={item.href} href={publicHref(item.href, locale)}>{item[locale]}</Link>)}
              </div>
            ))}
          </nav>
          <div className="public-footer-office">
            <h2>{bn ? "যোগাযোগ" : "Contact"}</h2>
            <Link href="/feni">{bn ? "ফেনি অফিস" : "Feni Office"}</Link>
            <address className="public-office-address">{officeAddress}</address>
            <a href={`mailto:${content.general.email}`}>{content.general.email}</a>
            <Link href="/contact">{bn ? "প্রকল্পের বিষয়ে যোগাযোগ" : "Project Enquiries"}</Link>
          </div>
        </div>
        <div className="public-footer-base">
          <div className="public-footer-info">
            <span>{content.footer.copyright}</span>
            <small>{bn ? banglaPublicCopy[content.footer.blurb] || content.footer.blurb : content.footer.blurb}</small>
          </div>
          <div className="public-footer-social">
            {Object.entries(content.social).filter(([, url]) => /^https?:\/\//i.test(url)).map(([name, url]) => (
              <a key={name} href={url} target="_blank" rel="noopener noreferrer">{name}</a>
            ))}
          </div>
          <div className="public-footer-access">
            <Link href="/client">{bn ? "ক্লায়েন্ট লগইন" : "Client Login"}</Link>
            <a href="https://app.landview.com.bd/login">{bn ? "স্টাফ লগইন" : "Staff Login"}</a>
          </div>
        </div>
      </footer>
    </div></PublicLocaleProvider>
  );
}
