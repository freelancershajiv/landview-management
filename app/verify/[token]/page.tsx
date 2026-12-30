import { officeAddress } from "@/lib/site-info";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { verifyProjectVerification } from "@/lib/billing-verification";
import { loadPublicBillingVerification } from "@/lib/public-billing-verification";
import styles from "./verify.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

const money = (value: number) =>
  new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(value || 0));

function displayDate(value: string) {
  const text = String(value || "").trim();
  if (!text) return "—";
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function displayDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default async function VerifyBillingPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { token } = await params;
  const bn = (await searchParams).lang === "bn";
  const t = (en: string, bangla: string) => bn ? bangla : en;
  const languageSwitch = <nav className={styles.languageSwitch} aria-label="Language"><a href="?lang=en" aria-current={!bn ? "page" : undefined}>EN</a><a href="?lang=bn" aria-current={bn ? "page" : undefined}>বাংলা</a></nav>;
  const decodedToken = decodeURIComponent(token || "");
  const verified = verifyProjectVerification(decodedToken);

  if (!verified) {
    return (
      <main className={styles.shell}>
        <section className={styles.card}>{languageSwitch}
          <div className={styles.brand}><img src="/land-view-logo-full.svg" alt="LAND VIEW Architects & Engineers" width={190} height={54}/></div>
          <div className={styles.invalidIcon}>!</div>
          <h1>{t("Verification failed","যাচাই ব্যর্থ")}</h1>
          <p>{t("This invoice verification QR is invalid or has been altered.","এই ইনভয়েসের কিউআর কোড অবৈধ অথবা পরিবর্তিত হয়েছে।")}</p>
          <Link href="https://www.landview.com.bd">{t("Visit LAND VIEW","ল্যান্ড ভিউ ওয়েবসাইট")}</Link>
        </section>
      </main>
    );
  }

  if (verified.version === 5 || verified.version === 6) {
    redirect(`/verify/${encodeURIComponent(decodedToken)}/invoice${bn ? "?lang=bn" : ""}`);
  }

  let record;
  try {
    record = await loadPublicBillingVerification(verified.fileId);
  } catch {
    return (
      <main className={styles.shell}>
        <section className={styles.card}>{languageSwitch}
          <div className={styles.brand}><img src="/land-view-logo-full.svg" alt="LAND VIEW Architects & Engineers" width={190} height={54}/></div>
          <div className={styles.invalidIcon}>!</div>
          <h1>{t("Live billing temporarily unavailable","লাইভ বিল সাময়িকভাবে অনুপলব্ধ")}</h1>
          <p>{"The current billing record could not be loaded. Please try again later."}</p>
          <p>The QR itself is valid for <strong>{verified.fileId}</strong>.</p>
          <Link href="https://www.landview.com.bd">{t("Visit LAND VIEW","ল্যান্ড ভিউ ওয়েবসাইট")}</Link>
        </section>
      </main>
    );
  }

  const fullInvoiceUrl = `/verify/${encodeURIComponent(decodedToken)}/invoice${bn ? "?lang=bn" : ""}`;

  return (
    <main className={styles.shell}>
      <section className={styles.card}>{languageSwitch}
        <header className={styles.header}>
          <div>
            <div className={styles.brand}><img src="/land-view-logo-full.svg" alt="LAND VIEW Architects & Engineers" width={190} height={54}/></div>
            
          </div>
          <div className={styles.verified}><b>✓</b><span>{t("VERIFIED","যাচাইকৃত")}</span></div>
        </header>

        <div className={styles.rule} />

        <section className={styles.hero}>
          <span>{t("PROJECT BILLING VERIFICATION","অফিসিয়াল ইনভয়েস যাচাই")}</span>
          <h1>{record.fileId}</h1>
          <p>{t("This QR verifies the project and always shows the latest approved billing and payment balance held by LAND VIEW.","এই কিউআর কোড প্রকল্পের সর্বশেষ অনুমোদিত বিল ও জমার হিসাব দেখায়।")}</p>
        </section>

        <section className={styles.totals}>
          <div><span>{t("Total Bill","মোট বিল")}</span><strong>{money(record.totals.gross)}</strong></div>
          {record.totals.discount>0 && <div><span>{t("Total Discount","মোট ছাড়")}</span><strong>{money(record.totals.discount)}</strong></div>}
          <div><span>{t("Total Paid","মোট জমা")}</span><strong>{money(record.totals.paid)}</strong></div>
          <div className={styles.totalDue}><span>{t("Current Due","বর্তমান বকেয়া")}</span><strong>{money(record.totals.due)}</strong></div>
        </section>

        <section className={styles.meta}>
          <div><span>{t("Project ID","ফাইল আইডি")}</span><strong>{record.fileId}</strong></div>
          <div><span>{t("Client","গ্রাহক")}</span><strong>{record.clientName || "—"}</strong></div>
          <div><span>{t("Project","প্রকল্প")}</span><strong>{record.projectName || record.projectType || "—"}</strong></div>
          <div><span>{t("Latest Invoice Date","সর্বশেষ ইনভয়েসের তারিখ")}</span><strong>{displayDate(record.invoiceDate)}</strong></div>
          <div><span>{t("Last Payment","সর্বশেষ জমা")}</span><strong>{record.lastPayment ? displayDate(record.lastPayment.date) : "—"}</strong></div>
          <div><span>{t("Status","অবস্থা")}</span><strong className={record.status === "FULL PAID" ? styles.paid : styles.due}>{record.status}</strong></div>
        </section>

        {record.lastPayment && (
          <section className={styles.lastPayment}>
            <div><span>{t("Latest Payment","সর্বশেষ জমা")}</span><strong>{money(record.lastPayment.amount)}</strong></div>
            <div><span>{t("Method","পদ্ধতি")}</span><strong>{record.lastPayment.method || "—"}</strong></div>
            <div><span>{t("Payment Ref.","জমার রেফারেন্স")}</span><strong>{record.lastPayment.paymentId || record.lastPayment.reference || "—"}</strong></div>
          </section>
        )}

        <section className={styles.categories}>
          {record.categories
            .filter((category) => category.items.length || category.payments.length || Math.abs(category.gross) > 0.009 || Math.abs(category.paid) > 0.009)
            .map((category) => (
              <article key={category.name}>
                <header><h2>{category.name}</h2><strong>{money(category.due)}</strong></header>
                <div><span>{t("Bill","বিল")}</span><b>{money(category.gross)}</b></div>
                {category.discount>0 && <div><span>{t("Discount","ছাড়")}</span><b>{money(category.discount)}</b></div>}
                <div><span>{t("Deposited","জমা")}</span><b>{money(category.paid)}</b></div>
                <div className={styles.categoryDue}><span>{t("Due","বকেয়া")}</span><b>{money(category.due)}</b></div>
                <details className={styles.expand}><summary>{t("Services","সেবা")}</summary>{category.items.map((item,index)=><div key={`${item.billId}-${index}`}><span>{item.description}</span><strong>{money(item.net)}</strong></div>)}</details>
                {category.payments.length>0 && <details open className={styles.expand+" "+styles.paymentPanel}><summary>{t("Payment Details","জমার বিবরণ")} ({category.payments.length})</summary>{category.payments.map((payment,index)=><div key={`${payment.paymentId}-${index}`}><span>{displayDate(payment.date)} · {payment.method}</span><strong>{money(payment.amount)}</strong></div>)}</details>}
              </article>
            ))}
        </section>

        <div className={styles.actions}>
          <Link className={styles.primaryAction} href={fullInvoiceUrl}>{t("View Full Invoice","সম্পূর্ণ ইনভয়েস দেখুন")}</Link>
          <span>{t("Full itemized bill, payment history, and Print / Save PDF are available inside.","সম্পূর্ণ বিল, জমার ইতিহাস এবং প্রিন্ট বা পিডিএফ সংরক্ষণের সুবিধা রয়েছে।")}</span>
        </div>

        <p className={styles.notice}>Public read-only invoice verification. New approved bills, discounts and payments are reflected automatically. Last checked {displayDateTime(record.updatedAt)}.</p>

        <footer><a href="tel:+8801902500400">{t("Contact LAND VIEW","ল্যান্ড ভিউতে যোগাযোগ")}</a>
          <strong>LAND VIEW — Architects & Engineers</strong>
          <span>{officeAddress} · www.landview.com.bd</span>
        </footer>
      </section>
    </main>
  );
}
