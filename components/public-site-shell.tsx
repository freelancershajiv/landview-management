import Link from "next/link";
import type { ReactNode } from "react";
import PublicHeader from "@/components/public-header";
import { publicHref, publicNavigation, type PublicLocale } from "@/lib/public-navigation";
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
    <div className="public-site-shell" lang={bn ? "bn-BD" : "en-BD"}>
      <a className="public-skip" href="#main-content">{bn ? "মূল বিষয়বস্তুতে যান" : "Skip to main content"}</a>
      <PublicHeader locale={locale} />
      <main id="main-content" tabIndex={-1}>{children}</main>
      <footer className="public-site-footer">
        <div className="public-footer-inner">
          <Link className="public-footer-brand" href={publicHref("/#home", locale)}>
            <img src="/land-view-logo.svg" width="48" height="48" alt="" />
            <span><strong>{content.general.alternateName}</strong><small>{bn ? "ইঞ্জিনিয়ার্স অ্যান্ড আর্কিটেক্টস" : "ENGINEERS & ARCHITECTS"}</small></span>
          </Link>
          <nav aria-label={bn ? "ফুটার নেভিগেশন" : "Footer navigation"}>
            {publicNavigation.map(item => <Link key={item.href} href={publicHref(item.href, locale)}>{item[locale]}</Link>)}
            <Link href="/case-studies">{bn ? "প্রকল্প পর্যালোচনা" : "Case Studies"}</Link>
          </nav>
          <div className="public-footer-info">
            <span>{content.footer.copyright}</span>
            <small>{bn ? banglaPublicCopy[content.footer.blurb] || content.footer.blurb : content.footer.blurb}</small>
            {Object.entries(content.social).filter(([, url]) => /^https?:\/\//i.test(url)).map(([name, url]) => (
              <a key={name} href={url} target="_blank" rel="noopener noreferrer">{name}</a>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}
