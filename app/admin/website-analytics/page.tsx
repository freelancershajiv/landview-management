import Link from "next/link";
export default function WebsiteAnalyticsPage(){
  return <section><h1>Website analytics</h1>
    <p>The former visitor tracker is retired. For enquiry totals and conversion status, open Website Leads.</p>
    <Link href="/admin/website-leads">Website Leads</Link>
  </section>;
}
