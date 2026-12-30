import { officeAddress } from "@/lib/site-info";
import type { Metadata } from "next";
import PublicInvoiceActions from "@/components/public-invoice-actions";
import { verifyProjectVerification } from "@/lib/billing-verification";
import { loadPublicBillVerification, loadPublicBillingVerification } from "@/lib/public-billing-verification";
import styles from "../verify.module.css";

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

export default async function PublicInvoicePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ lang?: string }> }) {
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
          <h1>{t("Invoice verification failed","ইনভয়েস যাচাই ব্যর্থ")}</h1>
          <p>{t("This invoice QR is invalid or has been altered.","এই ইনভয়েসের কিউআর কোড অবৈধ অথবা পরিবর্তিত হয়েছে।")}</p>
        </section>
      </main>
    );
  }

  let record;
  try {
    record = verified.version === 5
      ? await loadPublicBillVerification(verified.fileId, verified.billCode)
      : await loadPublicBillingVerification(verified.fileId,verified.version===6?verified.category:undefined);
  } catch {
    return (
      <main className={styles.shell}>
        <section className={styles.card}>{languageSwitch}
          <div className={styles.brand}><img src="/land-view-logo-full.svg" alt="LAND VIEW Architects & Engineers" width={190} height={54}/></div>
          <div className={styles.invalidIcon}>!</div>
          <h1>{t("Live invoice temporarily unavailable","লাইভ ইনভয়েস সাময়িকভাবে অনুপলব্ধ")}</h1>
          <p>{"The current invoice could not be loaded. Please try again later."}</p>
          <p>The QR itself is valid for <strong>{verified.fileId}</strong>.</p>
        </section>
      </main>
    );
  }

  const activeCategories = record.categories.filter(
    (category) => category.items.length || category.payments.length || Math.abs(category.gross) > 0.009 || Math.abs(category.paid) > 0.009,
  );
  const summaryUrl = `/verify/${encodeURIComponent(decodedToken)}${bn ? "?lang=bn" : ""}`;

  return (
    <main className={`${styles.shell} ${styles.invoiceShell}`}>
      <div className={styles.invoiceActionBar}>
        <PublicInvoiceActions summaryUrl={verified.version !== 4 ? null : summaryUrl} />
      </div>

      <article className={`${styles.card} ${styles.invoiceCard}`}>{languageSwitch}
        <header className={styles.header}>
          <div>
            <div className={styles.brand}><img src="/land-view-logo-full.svg" alt="LAND VIEW Architects & Engineers" width={190} height={54}/></div>
            
          </div>
          <div className={styles.verified}><b>✓</b><span>{t("VERIFIED","যাচাইকৃত")}</span></div>
        </header>

        <div className={styles.rule} />

        <section className={styles.invoiceTitle}>
          <div>
            <span>{verified.version === 5 ? "INDIVIDUAL VERIFIED INVOICE" : verified.version===6?"VERIFIED MASTER INVOICE":"PROJECT BILLING STATEMENT"}</span>
            <h1>{verified.version !== 4 ? record.invoiceId : record.fileId}</h1>
          </div>
          <div className={record.status === "FULL PAID" ? styles.invoicePaidStamp : styles.invoiceDueStamp}>{record.status}</div>
        </section>

        <section className={styles.invoiceInfoGrid}>
          <div><span>{t("File ID","ফাইল আইডি")}</span><strong>{record.fileId}</strong></div>
          <div><span>{verified.version === 5 ? t("Invoice Date","ইস্যুর তারিখ") : t("Latest Invoice Date","সর্বশেষ ইনভয়েসের তারিখ")}</span><strong>{displayDate(record.invoiceDate)}</strong></div>
          <div><span>{t("Client","গ্রাহক")}</span><strong>{record.clientName || "—"}</strong></div>
          <div><span>{t("Project","প্রকল্প")}</span><strong>{record.projectName || record.projectType || "—"}</strong></div>
          <div><span>{t("Project Type","প্রকল্পের ধরন")}</span><strong>{record.projectType || "—"}</strong></div>
          <div><span>{t("Floor / Story","তলা")}</span><strong>{record.floors || "—"}</strong></div>
          
          <div><span>{t("Contact","যোগাযোগ")}</span><strong>{record.phone || "—"}</strong></div>
          {record.paymentDueDate&&<div><span>{t("Payment Due Date","পরিশোধের শেষ তারিখ")}</span><strong>{displayDate(record.paymentDueDate)}</strong></div>}
          {record.billUpdatedAt&&<div><span>{t("Bill record updated","বিল রেকর্ড আপডেট")}</span><strong>{displayDate(record.billUpdatedAt)}</strong></div>}
        </section>

        {activeCategories.map((category) => (
          <section className={styles.invoiceSection} key={category.name}>
            <header className={styles.invoiceSectionHeader}>
              <div><span>{t("Service Category","সেবার বিভাগ")}</span><h2>{category.name}</h2></div>
              <strong>{category.due > 0.009 ? `${money(category.due)} due` : "Paid"}</strong>
            </header>

            <h3>{t("Bill Items","বিলের বিবরণ")}</h3>
            {category.items.length ? (
              <div className={styles.invoiceTableWrap}>
                <table className={styles.invoiceTable}>
                  <thead><tr><th>{t("Date","তারিখ")}</th><th>{t("Description","বিবরণ")}</th>{verified.version!==6&&<th>{t("Bill Ref.","বিল রেফারেন্স")}</th>}{category.name !== "Engineering Bill" && <><th>{t("Rate","দর")}</th><th>{t("Qty","পরিমাণ")}</th></>}<th>{t("Bill","বিল")}</th>{category.discount>0 && <><th>{t("Discount","ছাড়")}</th><th>{t("Net","নিট")}</th></>}</tr></thead>
                  <tbody>
                    {category.items.map((item, index) => (
                      <tr key={`${item.billId}-${index}`}>
                        <td>{displayDate(item.date)}</td>
                        <td>{item.description || "—"}</td>
                        {verified.version!==6&&<td>{item.billId || "—"}</td>}
                        {category.name !== "Engineering Bill" && <><td>{item.rate ? money(item.rate) : "—"}</td><td>{item.quantity || "—"}</td></>}
                        <td>{money(item.amount)}</td>
                        {category.discount>0 && <><td>{money(item.discount)}</td>
                        <td><strong>{money(item.net)}</strong></td></>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className={styles.invoiceEmpty}>{t("No individual bill items are recorded in this category.","এই বিভাগে কোনো বিলের বিবরণ নেই।")}</p>}

            <div className={styles.invoiceCategoryTotals}>
              <div><span>{t("Total Bill","মোট বিল")}</span><strong>{money(category.gross)}</strong></div>
              {category.discount>0 && <div><span>{t("Total Discount","মোট ছাড়")}</span><strong>−{money(category.discount)}</strong></div>}
            </div>
            <h3>{t("Payment History","জমার ইতিহাস")}</h3>
            {category.payments.length ? (
              <div className={styles.invoiceTableWrap}>
                <table className={styles.invoiceTable}>
                  <thead><tr><th>{t("Date","তারিখ")}</th><th>{t("Payment Ref.","জমার রেফারেন্স")}</th><th>{t("Method","পদ্ধতি")}</th><th>{t("Status","অবস্থা")}</th><th>{t("Amount","পরিমাণ")}</th></tr></thead>
                  <tbody>
                    {category.payments.map((payment, index) => (
                      <tr key={`${payment.paymentId}-${index}`}>
                        <td>{displayDate(payment.date)}</td>
                        <td>{payment.paymentId || "—"}</td>
                        <td>{payment.method || "—"}</td>
                        <td>{payment.status || "Approved"}</td>
                        <td><strong>{money(payment.amount)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className={styles.invoiceEmpty}>{t("No deposits are recorded in this category.","এই বিভাগে কোনো জমা নেই।")}</p>}

            <div className={styles.invoiceCategoryTotals}>
              <div><span>{t("Deposited","জমা")}</span><strong>{money(category.paid)}</strong></div>
              <div><span>{t("Due","বকেয়া")}</span><strong>{money(category.due)}</strong></div>
            </div>
          </section>
        ))}

        {verified.version!==5 && verified.version!==6 && <section className={styles.invoiceGrandTotals}>
          <div><span>{t("Total Bill","মোট বিল")}</span><strong>{money(record.totals.gross)}</strong></div>
          {record.totals.discount>0 && <div><span>{t("Total Discount","মোট ছাড়")}</span><strong>{money(record.totals.discount)}</strong></div>}
          <div><span>{t("Total Paid","মোট জমা")}</span><strong>{money(record.totals.paid)}</strong></div>
          <div className={styles.invoiceGrandDue}><span>{t("Current Due","বর্তমান বকেয়া")}</span><strong>{money(record.totals.due)}</strong></div>
        </section>}

        <p className={styles.notice}>{verified.version === 5
          ? "Invoice-specific live verification. Only payments allocated to this invoice are included. The original issue date is preserved; this shows the current bill revision and approved allocations, not an archived copy of a printed invoice."
          : verified.version===6?"This is the live master invoice for this service category. Original service allocations and approved category balances are preserved.":"This is a live, read-only LAND VIEW project statement. Approved bills, discounts and payments update the figures shown here automatically."}</p>

        <footer><a href="tel:+8801902500400">{t("Contact LAND VIEW","ল্যান্ড ভিউতে যোগাযোগ")}</a>
          <strong>LAND VIEW — Architects & Engineers</strong>
          <span>{officeAddress} · www.landview.com.bd</span>
        </footer>
      </article>
    </main>
  );
}
