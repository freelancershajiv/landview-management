"use client";

import Link from "next/link";
import { useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { BillingDocumentScope } from "@/components/billing-document-scope";
import { landViewApi, type FinanceSheetData } from "@/lib/api";
import {
  buildSheetInvoices,
  normalizeFileId,
  type SheetInvoices,
} from "@/lib/sheet-invoices";
import ProjectBillingDocument from "@/components/project-billing-document-revamp";
import {
  billingVerificationSnapshot,
  printBillingPdf,
  billingPdfTitle,
} from "@/components/project-billing-document";
import EmailInvoiceButton from "@/components/email-invoice-button";
import WhatsAppInvoiceButton from "@/components/whatsapp-invoice-button";
import { downloadBillingJpgV4, downloadBillingPdfV4, openBillingPreviewV4 } from "@/lib/billing-pdf-v4";
import InvoicePaymentReconciliationPanel, { type InvoicePaymentReconciliation } from "@/components/invoice-payment-reconciliation-panel";
import styles from "./invoice.module.css";

const BILLING_SNAPSHOT_PREFIX = "landview_billing_snapshot_v4:";
const BILLING_SNAPSHOT_TTL_MS = 0;

type BillingSnapshot = { savedAt: number; billing: SheetInvoices };
type InvoiceHistoryEntry = {
  id: string; invoiceCode: string; billCode: string; documentKind?: string; generatedAt: string; actor: string;
  net: number; paid: number; due: number;
};
type InvoiceRevisionEntry = {
  kind: string; reference: string; billCode: string; date: string;
  amount: number; reason: string; status: string; actor: string;
};
type ProjectBillingBundle = {
  projectId: string;
  sheets: FinanceSheetData[];
  billPayments: { billCode: string; invoiceCode: string; paymentCode: string; date: string; amount: number; details: string }[];
  reconciliation?: InvoicePaymentReconciliation | null;
  updatedAt?: string;
  mode?: string;
  commercial?: { contractStatus: string; proposalCode: string; totals: { contract: number; billed: number; paid: number; due: number; unbilled: number }; services: { serviceName: string; billingCategory: string; workflowStatus: string; contractNet: number; billed: number; paid: number; due: number; unbilled: number; nextBilling: { milestone: string; trigger: string; amount: number; status: string } | null }[] } | null;
};
type FileListProject = { id: string; name: string; type: string; floor: string };
type SingleBillOption = {
  key: string;
  categoryIndex: number;
  itemIndex: number;
  categoryName: string;
  service: string;
  amount: number;
  discount: number;
  netAmount: number;
  status: string;
};
type ReceivableBillItem = SheetInvoices["invoices"][number]["items"][number] & {
  billId?: string;
  billInvoiceCode?: string;
  billIssueDate?: string;
  billPaidAmount?: number;
  billDueAmount?: number;
  billPayments?: SheetInvoices["invoices"][number]["payments"];
};

function snapshotKey(id: string) {
  return `${BILLING_SNAPSHOT_PREFIX}LV-${id}`;
}

function readBillingSnapshot(id: string): SheetInvoices | null {
  try {
    const raw = sessionStorage.getItem(snapshotKey(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BillingSnapshot;
    if (!parsed?.billing?.id || !parsed.savedAt || BILLING_SNAPSHOT_TTL_MS <= 0 || Date.now() - parsed.savedAt > BILLING_SNAPSHOT_TTL_MS) {
      sessionStorage.removeItem(snapshotKey(id));
      return null;
    }
    return parsed.billing;
  } catch { return null; }
}

function saveBillingSnapshot(id: string, billing: SheetInvoices) {
  if (BILLING_SNAPSHOT_TTL_MS <= 0) return;
  try { sessionStorage.setItem(snapshotKey(id), JSON.stringify({ savedAt: Date.now(), billing } satisfies BillingSnapshot)); }
  catch {}
}

function numberValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function moneyValue(value: unknown) {
  const cleaned = String(value ?? "").replace(/,/g, "").replace(/[^0-9.-]/g, "");
  if (!cleaned) return Number.NaN;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function normalizedService(value: unknown) {
  return String(value ?? "")
    .replace(/^\[(Engineering Bill|Design Books|Supervision Bill|Other Services Bill)\]\s*/i, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function attachCanonicalBillAmounts(
  billing: SheetInvoices, sheets: FinanceSheetData[], id: string,
  allocatedPayments: ProjectBillingBundle["billPayments"] = [],
) {
  const tabByCategory: Record<string, string> = {
    Engineering: "Design Bill",
    "Design Books": "Design Books Bill",
    Supervision: "Supervision Bill",
    Others: "Others Bill",
  };
  const normalizedId = normalizeFileId(id);

  for (const category of billing.invoices) {
    const tabName = tabByCategory[category.name];
    if (!tabName) continue;
    const source = sheets.find((sheet) => sheet.tab === tabName);
    if (!source) continue;
    const rows = (source.rows || []).filter((row) => normalizeFileId(String(row[0] || "")) === normalizedId);
    const used = new Set<number>();

    for (const item of category.items) {
      const targetService = normalizedService(item.service);
      const targetAmount = numberValue(item.amount);
      const billId = String((item as ReceivableBillItem).billId || "").trim();
      const index = rows.findIndex((row, rowIndex) => {
        if (used.has(rowIndex)) return false;
        const rowBillId = String(row[5] || "").trim();
        // Never attach another bill's payment or invoice code based on its label/price.
        if (billId || rowBillId) return !!billId && !!rowBillId && billId.toLowerCase() === rowBillId.toLowerCase();
        if (normalizedService(row[1]) !== targetService) return false;
        const rowAmount = moneyValue(row[4]);
        return Number.isFinite(rowAmount) && Math.abs(rowAmount - targetAmount) < 0.01;
      });
      if (index < 0) continue;
      used.add(index);
      const row = rows[index];
      const paid = moneyValue(row[9]);
      const due = moneyValue(row[10]);
      const extended = item as ReceivableBillItem;
      extended.billId = String(row[5] || "").trim();
      extended.billInvoiceCode = String(row[11] || "").trim();
      extended.billIssueDate = String(row[12] || "").trim();
      extended.billPayments = allocatedPayments
        .filter((payment) => payment.billCode.toLowerCase() === extended.billId?.toLowerCase())
        .map((payment) => ({
          date: payment.date,
          details: payment.details,
          amount: Math.max(0, numberValue(payment.amount)),
          verification: "Verified" as const,
          incomeId: payment.paymentCode,
        }));
      // The receivable endpoint owns each bill's payment allocation. A project-level
      // or category-level payment must never make an unrelated single bill paid.
      if (Number.isFinite(paid)) extended.billPaidAmount = Math.max(0, paid);
      if (Number.isFinite(due)) extended.billDueAmount = Math.max(0, due);
      if (String(row[6] || "").trim()) extended.billStatus = String(row[6]).trim().toLowerCase();
    }
  }
  return billing;
}

function singleBillAmounts(item: SheetInvoices["invoices"][number]["items"][number]) {
  const amount = Math.max(0, numberValue(item.amount));
  const explicitDiscount = Number(item.billDiscount);
  const explicitNet = Number(item.billNetAmount);
  const discount = Number.isFinite(explicitDiscount)
    ? Math.max(0, explicitDiscount)
    : Number.isFinite(explicitNet)
      ? Math.max(0, amount - explicitNet)
      : 0;
  const netAmount = Number.isFinite(explicitNet)
    ? Math.max(0, explicitNet)
    : Math.max(0, amount - discount);
  return { amount, discount, netAmount };
}

function singleBillOptions(result: SheetInvoices): SingleBillOption[] {
  const options: SingleBillOption[] = [];
  result.invoices.forEach((category, categoryIndex) => {
    category.items.forEach((item, itemIndex) => {
      const values = singleBillAmounts(item);
      const status = String(item.billStatus || "").trim().toLowerCase();
      // Draft/voided bills have no issuable single-invoice document.
      if (values.amount <= 0.009 || ["draft", "void", "voided", "cancelled", "canceled", "rejected"].includes(status)) return;
      if (!String((item as ReceivableBillItem).billId || "").startsWith("BILL-")) return;
      options.push({
        key: `${categoryIndex}:${itemIndex}`,
        categoryIndex,
        itemIndex,
        categoryName: category.name,
        service: String(item.service || `${category.name} Bill`).trim() || `${category.name} Bill`,
        amount: values.amount,
        discount: values.discount,
        netAmount: values.netAmount,
        status: String(item.billStatus || "").trim(),
      });
    });
  });
  return options;
}

function buildSingleBill(result: SheetInvoices, selectionKey: string): SheetInvoices | null {
  const [categoryIndexText, itemIndexText] = selectionKey.split(":");
  const categoryIndex = Number(categoryIndexText);
  const itemIndex = Number(itemIndexText);
  if (!Number.isInteger(categoryIndex) || !Number.isInteger(itemIndex)) return null;

  const category = result.invoices[categoryIndex];
  const item = category?.items?.[itemIndex];
  if (!category || !item) return null;

  const { amount, discount, netAmount } = singleBillAmounts(item);
  const status = String(item.billStatus || "").trim().toLowerCase();
  const fullyPaid = ["paid", "fully paid", "full paid", "settled", "complete", "completed"].includes(status);
  const receivableItem = item as ReceivableBillItem;
  // Prefer the payment allocated to this exact bill. The printed due amount
  // must reconcile with the printed paid amount, even if an older due snapshot
  // is zero or a different supervision bill received a payment.
  const explicitPaid = receivableItem.billPaidAmount;
  const explicitDue = receivableItem.billDueAmount;
  const hasAllocatedPaid = typeof explicitPaid === "number" && Number.isFinite(explicitPaid);
  const hasAuthoritativeDue = typeof explicitDue === "number" && Number.isFinite(explicitDue);
  const paid = hasAllocatedPaid
    ? Math.min(netAmount, Math.max(0, explicitPaid))
    : hasAuthoritativeDue
      ? Math.min(netAmount, Math.max(0, netAmount - explicitDue))
      : fullyPaid ? netAmount : 0;
  const due = Math.max(0, netAmount - paid);
  const linkedAmount = (receivableItem.billPayments || []).reduce((sum, payment) => sum + Math.max(0, Number(payment.amount) || 0), 0);
  // A historical Paid record without a matching allocation is review-only.
  // Never manufacture a new due or claim that an unlinked payment was verified.
  const allocationReview = Math.abs(linkedAmount - paid) > 0.01 && (fullyPaid || paid > 0.009 || linkedAmount > 0.009);
  const serviceName = String(item.service || category.name || "Single Bill").trim() || "Single Bill";

  const singleCategory = {
    ...category,
    name: serviceName,
    items: [item],
    payments: receivableItem.billPayments || [],
    gross: amount,
    discount,
    paid,
    due,
  };

  return {
    ...result,
    client: {
      ...result.client,
      status: due > 0.009 ? (paid > 0.009 ? "Partially Paid / Due" : "Unpaid / Due") : "Full Paid",
      issueDate: receivableItem.billIssueDate || result.client.issueDate,
    },
    document: {
      kind: "single",
      category: category.name,
      invoiceCode: receivableItem.billInvoiceCode || (receivableItem.billId?.startsWith("BILL-") ? `INV-${receivableItem.billId}` : ""),
      billCode: receivableItem.billId || "",
      issueDate: receivableItem.billIssueDate || "",
      generatedAt: new Date().toISOString(),
      allocationReview,
      allocatedAmount: linkedAmount,
    },
    invoices: [singleCategory],
    totals: {
      ...result.totals,
      gross: amount,
      discount,
      paid,
      due,
    },
  };
}

async function loadProjectBillingBundle(id: string): Promise<ProjectBillingBundle> {
  const response = await fetch(`/api/project-billing?fileId=${encodeURIComponent(`LV-${id}`)}`, {
    method: "GET", credentials: "same-origin", cache: "no-store",
  });
  let json: any = null;
  try { json = await response.json(); }
  catch { throw new Error("The billing service returned an invalid response."); }
  if (!response.ok || !json?.success || !json?.data) throw new Error(String(json?.error || "Could not load project billing."));
  if (!Array.isArray(json.data.sheets)) throw new Error("The billing service returned incomplete finance data.");
  return {
    projectId: String(json.data.projectId || `LV-${id}`),
    sheets: json.data.sheets as FinanceSheetData[],
    billPayments: Array.isArray(json.data.billPayments) ? json.data.billPayments : [],
    reconciliation: json.data.reconciliation && Array.isArray(json.data.reconciliation.bills)
      ? json.data.reconciliation as InvoicePaymentReconciliation : null,
    updatedAt: String(json.data.updatedAt || ""),
    mode: String(json.data.mode || ""),
    commercial: json.data.commercial && Array.isArray(json.data.commercial.services) ? json.data.commercial : null,
  };
}

export default function ProjectBillingPage() {
  const scope = useContext(BillingDocumentScope);
  const fixedProjectId=scope?.projectId;
  const onBusyChange=scope?.onBusyChange;
  const [fileId, setFileId] = useState(fixedProjectId || "");
  const [result, setResult] = useState<SheetInvoices | null>(null);
  const [commercial, setCommercial] = useState<ProjectBillingBundle["commercial"]>(null);
  const [reconciliation, setReconciliation] = useState<InvoicePaymentReconciliation | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [verificationUrl, setVerificationUrl] = useState("");
  const [verificationError, setVerificationError] = useState("");
  const [dueDocument, setDueDocument] = useState<SheetInvoices | null>(null);
  const dueOnly = Boolean(dueDocument);
  const [singleBillOpen, setSingleBillOpen] = useState(false);
  const [singleBillSelection, setSingleBillSelection] = useState("");
  const [singleBillPrint, setSingleBillPrint] = useState<SheetInvoices | null>(null);
  const [singleBillVerificationUrl, setSingleBillVerificationUrl] = useState("");
  const [generatingSingleBill, setGeneratingSingleBill] = useState(false);
  const [archivingStatement, setArchivingStatement] = useState(false);
  const [invoiceHistory, setInvoiceHistory] = useState<InvoiceHistoryEntry[]>([]);
  const [invoiceRevisions, setInvoiceRevisions] = useState<InvoiceRevisionEntry[]>([]);
  const [fileListProjects, setFileListProjects] = useState<FileListProject[]>([]);
  const [fileListLoading, setFileListLoading] = useState(true);
  const [fileListError, setFileListError] = useState("");
  const request = useRef(0);
  useEffect(()=>{onBusyChange?.(busy || refreshing || generatingSingleBill || archivingStatement || !!singleBillPrint || dueOnly);},[onBusyChange,busy,refreshing,generatingSingleBill,archivingStatement,singleBillPrint,dueOnly]);

  useEffect(() => {
    if (fixedProjectId) {setFileListLoading(false);return;}
    let active = true;
    async function loadProjects() {
      setFileListLoading(true); setFileListError("");
      try {
        const sheet = await landViewApi.getFinanceSheet("File List");
        if (!active) return;
        const projects = (sheet.rows || []).map((row): FileListProject | null => {
          const normalized = normalizeFileId(String(row[0] || ""));
          if (!normalized) return null;
          return { id: `LV-${normalized}`, name: String(row[1] || "").trim(), floor: String(row[4] || "").trim(), type: String(row[5] || "").trim() };
        }).filter((item): item is FileListProject => Boolean(item)).sort((a, b) => Number(b.id.replace("LV-", "")) - Number(a.id.replace("LV-", "")));
        setFileListProjects(projects);
      } catch (err) {
        if (active) setFileListError(err instanceof Error ? err.message : "Could not load projects from File List.");
      } finally { if (active) setFileListLoading(false); }
    }
    void loadProjects();
    return () => { active = false; };
  }, [fixedProjectId]);

  async function loadInvoiceHistory(file: string) {
    try {
      const response = await fetch(`/api/billing-document-history?fileId=${encodeURIComponent(file)}`, {
        credentials: "same-origin", cache: "no-store",
      });
      const json = await response.json();
      if (response.ok && json?.success && Array.isArray(json.data)) {
        setInvoiceHistory(json.data as InvoiceHistoryEntry[]);
        setInvoiceRevisions(Array.isArray(json.revisions) ? json.revisions as InvoiceRevisionEntry[] : []);
      }
    } catch {
      // History is supplemental; the document remains usable if the audit read is unavailable.
    }
  }

  async function createVerification(billing: SheetInvoices, version: number) {
    try {
      const response = await fetch("/api/billing-verification", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: billing.id, billing: billingVerificationSnapshot(billing) }),
      });
      const json = await response.json();
      if (!response.ok || !json?.success || !json?.url) throw new Error(json?.error || "Could not create verification link.");
      if (request.current === version) setVerificationUrl(String(json.url));
    } catch (err) {
      if (request.current === version) setVerificationError(err instanceof Error ? err.message : "Could not create verification link.");
    }
  }

  async function fetchFreshBilling(id: string) {
    const bundle = await loadProjectBillingBundle(id);
    if (normalizeFileId(bundle.projectId) !== id) throw new Error("The billing response belongs to a different project.");
    const billing = attachCanonicalBillAmounts(
      buildSheetInvoices(bundle.sheets, id, { useCollectibleDue: true }),
      bundle.sheets,
      id,
      bundle.billPayments,
    );
    return { billing, commercial: bundle.commercial, reconciliation: bundle.reconciliation };
  }

  async function refreshBilling(id: string, version: number, background: boolean) {
    try {
      const fresh = await fetchFreshBilling(id);
      if (version !== request.current) return;
      const billing = fresh.billing;
      if (normalizeFileId(billing.id) !== id) throw new Error("Invoice project does not match the selected file.");
      setCommercial(fresh.commercial || null);
      setReconciliation(fresh.reconciliation || null);
      saveBillingSnapshot(id, billing);
      setResult(billing);
      void loadInvoiceHistory(billing.id);
      setVerificationUrl(""); setVerificationError("");
      void createVerification(billing, version);
      setError("");
    } catch (err) {
      if (version !== request.current) return;
      setError(err instanceof Error ? err.message : "Could not load project billing.");
      if (background) setResult(null); // Never issue from a cached snapshot after refresh failure.
    } finally {
      if (version === request.current) { setBusy(false); setRefreshing(false); }
    }
  }

  async function openBilling(rawId: string) {
    const id = normalizeFileId(rawId);
    if (!id || (fixedProjectId && normalizeFileId(fixedProjectId) !== id)) return setError("Select the correct project before generating invoices.");
    const version = ++request.current;
    setDueDocument(null);
    setFileId(fixedProjectId || `LV-${id}`);
    setReconciliation(null);
    setError(""); setVerificationUrl(""); setVerificationError("");
    setSingleBillOpen(false); setSingleBillSelection(""); setSingleBillPrint(null);
            setSingleBillVerificationUrl(""); setInvoiceHistory([]); setInvoiceRevisions([]);

    const snapshot = fixedProjectId ? null : readBillingSnapshot(id);
    if (snapshot) {
      setResult(snapshot); setBusy(false); setRefreshing(true);
      void refreshBilling(id, version, true);
      return;
    }

    setResult(null); setCommercial(null); setBusy(true); setRefreshing(false);
    await refreshBilling(id, version, false);
  }

  useEffect(() => {
    if (!dueDocument) return;
    const restore = () => setDueDocument(null);
    window.addEventListener("afterprint", restore, { once: true });
    const timer = window.setTimeout(() => {
      void printBillingPdf(dueDocument).then((printed) => { if (!printed) restore(); }, restore);
    }, 120);
    const fallbackTimer = window.setTimeout(restore, 120000);
    return () => { window.clearTimeout(timer); window.clearTimeout(fallbackTimer); window.removeEventListener("afterprint", restore); };
  }, [dueDocument]);

  useEffect(() => {
    if (!singleBillPrint) return;
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      setSingleBillPrint(null);
      setSingleBillSelection("");
      setSingleBillVerificationUrl("");
    };
    window.addEventListener("afterprint", restore, { once: true });
    const printTimer = window.setTimeout(() => {
      void printBillingPdf(singleBillPrint).then((printed) => { if (!printed) restore(); }, restore);
    }, 160);
    const fallbackTimer = window.setTimeout(restore, 60000);
    return () => {
      window.clearTimeout(printTimer);
      window.clearTimeout(fallbackTimer);
      window.removeEventListener("afterprint", restore);
    };
  }, [singleBillPrint]);

  async function archiveStatement(kind: "project" | "due") {
    if (!result || archivingStatement || refreshing || !verificationUrl) return false;
    const version = request.current;
    setArchivingStatement(true);
    setError("");
    try {
      const response = await fetch("/api/billing-verification", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: result.id, documentKind: kind, expectedTotals: { net: Math.max(0, result.totals.gross - result.totals.discount), paid: result.totals.paid, due: result.totals.due } }),
      });
      const json = await response.json();
      if (!response.ok || !json?.success) throw new Error(String(json?.error || "Could not archive the statement."));
      if (version !== request.current) return false;
      void loadInvoiceHistory(result.id);
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not archive the statement.");
      return false;
    } finally {
      setArchivingStatement(false);
    }
  }

  async function generateDueBill() {
    if (!result || Number(result.totals.due || 0) <= 0.009) return;
    const version = request.current;
    if (!(await archiveStatement("due")) || version !== request.current) return;
    setSingleBillOpen(false);
    setSingleBillPrint(null);
    setDueDocument({ ...result, document: { ...result.document, kind: "due" } });
  }

  function openSingleBillGenerator() {
    if (!result || refreshing) return;
    const available = singleBillOptions(result);
    setDueDocument(null);
    setSingleBillSelection(available.length === 1 ? available[0].key : "");
    setSingleBillOpen(true);
  }

  async function generateSingleBill(selection = singleBillSelection, expectedInvoice = "") {
    if (!result || !selection || generatingSingleBill || refreshing || !verificationUrl) return;
    const version = request.current;
    const single = buildSingleBill(result, selection);
    const billCode = single?.document?.billCode;
    if (!single || !billCode?.startsWith("BILL-")) {
      setError("An issued bill reference is required. Refresh billing before generating this invoice.");
      return;
    }
    setGeneratingSingleBill(true);
    setError("");
    try {
      const response = await fetch("/api/billing-verification", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: single.id, billCode, expectedTotals: { net: Math.max(0, single.totals.gross - single.totals.discount), paid: single.totals.paid, due: single.totals.due } }),
      });
      const json = await response.json();
      if (!response.ok || !json?.success || !json?.url || !json?.invoiceCode) {
        throw new Error(String(json?.error || "Could not verify or archive this invoice."));
      }
      if (version !== request.current) return;
      if (expectedInvoice && json.invoiceCode !== expectedInvoice) throw new Error("The invoice reference has changed. Refresh the Invoice Center before printing.");
      single.document = { ...single.document, kind: "single", invoiceCode: String(json.invoiceCode) };
      setSingleBillVerificationUrl(String(json.url));
      setSingleBillOpen(false);
      setDueDocument(null);
      setSingleBillPrint(single);
      void loadInvoiceHistory(single.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not generate the invoice.");
    } finally {
      setGeneratingSingleBill(false);
    }
  }

  async function load(event: FormEvent) {
    event.preventDefault();
    await openBilling(fileId);
  }

  useEffect(() => {
    const requested = normalizeFileId(fixedProjectId || new URLSearchParams(window.location.search).get("fileId") || "");
    if (requested) void openBilling(requested);
    // Open-on-arrival is intentionally a one-time action for Billing → Open links.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (fixedProjectId || !result || busy || refreshing || !verificationUrl) return;
    const url = new URL(window.location.href);
    if (normalizeFileId(url.searchParams.get("fileId") || "") !== normalizeFileId(result.id)) return;
    const fragment = url.hash.slice(1);
    const params = new URLSearchParams(fragment);
    if (fragment !== "due" && !params.has("invoice")) return;
    // Consume the request before archiving so rerenders and reloads cannot repeat it.
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
    if (fragment === "due") {
      if (result.totals.due <= 0.009) setError("This project has no outstanding balance.");
      else void generateDueBill();
      return;
    }
    const invoice = params.get("invoice");
    const option = singleBillOptions(result).find(({ categoryIndex, itemIndex }) => {
      const item = result.invoices[categoryIndex].items[itemIndex] as ReceivableBillItem;
      return item.billId === params.get("bill") && item.billInvoiceCode === invoice;
    });
    if (option && invoice) void generateSingleBill(option.key, invoice);
    else setError("This invoice could not be matched to its issued bill. Refresh the Invoice Center before printing.");
    // The URL fragment is a one-time action after the selected project is verified.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedProjectId, result, busy, refreshing, verificationUrl]);

  const visibleBilling = singleBillPrint || dueDocument || result;
  const billOptions = result ? singleBillOptions(result) : [];

  return (
    <div className={styles.workspace}>
      <div className={styles.header}>
        <div>
          {!fixedProjectId && <Link className="lv-invoice-back" href="/admin/billing">← Billing</Link>}
          <span className={styles.eyebrow}>LAND VIEW / BILLING</span>
          <h1>Invoice</h1>
          <p>{fixedProjectId ? "Generate documents for "+fixedProjectId : "Select a project to generate its current billing documents."}</p>
        </div>
        {result && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
            <button className={styles.printButton} type="button" onClick={openSingleBillGenerator} disabled={singleBillPrint !== null || refreshing || generatingSingleBill || !verificationUrl || archivingStatement || dueOnly}>
              {refreshing ? "Refreshing Bills…" : singleBillPrint ? "Generating Single Bill…" : "Generate Single Bill"}
            </button>
            {Number(result.totals.due || 0) > 0.009 && (
              <button className={styles.printButton} type="button" onClick={() => void generateDueBill()} disabled={dueOnly || singleBillPrint !== null || archivingStatement || refreshing || !verificationUrl || generatingSingleBill}>
                {dueOnly ? "Generating Due Bill…" : "Generate Due Bill"}
              </button>
            )}
            <button className={styles.printButton} type="button" onClick={() => void (async () => { if (await archiveStatement("project")) await printBillingPdf(result); })()} disabled={singleBillPrint !== null || archivingStatement || refreshing || !verificationUrl || dueOnly || generatingSingleBill}>Print / Save PDF</button>
            <details className="lvb5-invoice-tools"><summary>More document options</summary><div style={{display:"flex",gap:8,flexWrap:"wrap",padding:"8px 0"}}>
            <button className={styles.printButton} type="button" onClick={() => { try { openBillingPreviewV4(result, billingPdfTitle(result)); } catch (error) { setError(error instanceof Error ? error.message : "Could not open A4 preview."); } }} disabled={singleBillPrint !== null || archivingStatement || refreshing || !verificationUrl || dueOnly || generatingSingleBill}>A4 Preview</button>
            <button className={styles.printButton} type="button" onClick={() => void (async () => { if (await archiveStatement("project")) await downloadBillingPdfV4(result, billingPdfTitle(result)); })().catch((error) => setError(error instanceof Error ? error.message : "Could not download PDF."))} disabled={singleBillPrint !== null || archivingStatement || refreshing || !verificationUrl || dueOnly || generatingSingleBill}>Download PDF</button>
            <button className={styles.printButton} type="button" onClick={() => void (async () => { if (await archiveStatement("project")) await downloadBillingJpgV4(result, billingPdfTitle(result)); })().catch((error) => setError(error instanceof Error ? error.message : "Could not save JPG."))} disabled={singleBillPrint !== null || archivingStatement || refreshing || !verificationUrl || dueOnly || generatingSingleBill}>Save JPG</button>
            <EmailInvoiceButton result={result} verificationUrl={verificationUrl} className={styles.printButton} />
            <WhatsAppInvoiceButton result={result} verificationUrl={verificationUrl} className={styles.printButton} />
            </div></details>
          </div>
        )}
      </div>

      {!fixedProjectId && <form className={styles.lookup} onSubmit={load}>
        <label htmlFor="billing-file">Project / File ID</label>
        <input
          id="billing-file"
          list="billing-project-list"
          placeholder={fileListLoading ? "Loading projects from File List…" : "Search LV-209 or choose a project"}
          value={fileId}
          onChange={(event) => {
            setFileId(event.target.value); setResult(null); setError(""); setVerificationUrl(""); setVerificationError("");
            setSingleBillOpen(false); setSingleBillSelection(""); setSingleBillPrint(null);
            setSingleBillVerificationUrl(""); setInvoiceHistory([]); setInvoiceRevisions([]); setReconciliation(null);
            request.current++; setBusy(false); setRefreshing(false);
          }}
          required autoComplete="off"
        />
        <datalist id="billing-project-list">
          {fileListProjects.map((project) => <option key={project.id} value={project.id}>{[project.name, project.type, project.floor].filter(Boolean).join(" · ")}</option>)}
        </datalist>
        <button disabled={busy}>{busy ? "Loading…" : refreshing ? "Refreshing…" : "View billing"}</button>
        <span style={{ width: "100%", fontSize: 10, color: fileListError ? "#ffb4aa" : "#94a3ad" }}>
          {fileListError ? `File List unavailable: ${fileListError}` : fileListLoading ? "Loading project register…" : `${fileListProjects.length} projects pulled from Billing → File List`}
        </span>
      </form>}

      {error && <div className={styles.error} role="alert">{error}</div>}
      {busy && <div className={styles.loading} role="status">Loading this project’s billing data…</div>}
      {refreshing && result && <div className={styles.loading} role="status">Bill opened from recent snapshot · checking latest billing and payment data in background…</div>}

      {singleBillOpen && result && (
        <div
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setSingleBillOpen(false); }}
          style={{ position: "fixed", inset: 0, zIndex: 1200, background: "rgba(8,18,16,.56)", backdropFilter: "blur(5px)", display: "grid", placeItems: "center", padding: 20 }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="single-bill-title" style={{ width: "min(680px,100%)", maxHeight: "88vh", overflow: "auto", borderRadius: 18, border: "1px solid rgba(140,160,155,.28)", background: "var(--theme-bg-_fff, #fff)", boxShadow: "0 28px 80px rgba(8,18,16,.28)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 18, alignItems: "flex-start", padding: "20px 22px 16px", borderBottom: "1px solid rgba(140,160,155,.20)" }}>
              <div>
                <span style={{ display: "block", fontSize: 10, fontWeight: 800, letterSpacing: ".12em", color: "#708078", marginBottom: 5 }}>SINGLE BILL GENERATION</span>
                <h2 id="single-bill-title" style={{ margin: 0, fontSize: 22 }}>Which individual bill do you want to generate?</h2>
                <p style={{ margin: "6px 0 0", color: "#738078", fontSize: 12 }}>Each bill entry is listed separately. Its own discount and net amount will be used for {result.id}.</p>
              </div>
              <button type="button" onClick={() => setSingleBillOpen(false)} aria-label="Close" style={{ border: 0, background: "transparent", fontSize: 26, cursor: "pointer", lineHeight: 1, color: "#64726c" }}>×</button>
            </div>

            <div style={{ padding: "16px 22px", display: "grid", gap: 10 }}>
              {billOptions.map((bill) => {
                const selected = singleBillSelection === bill.key;
                return (
                  <button
                    key={bill.key}
                    type="button"
                    onClick={() => setSingleBillSelection(bill.key)}
                    style={{ width: "100%", display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 12, textAlign: "left", padding: "14px 15px", borderRadius: 12, border: selected ? "1px solid #b51f2e" : "1px solid rgba(140,160,155,.26)", background: selected ? "rgba(181,31,46,.08)" : "transparent", color: "inherit", cursor: "pointer" }}
                  >
                    <span>
                      <strong style={{ display: "block", fontSize: 14 }}>{bill.service}</strong>
                      <small style={{ display: "block", marginTop: 4, color: "#78857f" }}>{bill.categoryName} Bill{bill.status ? ` · ${bill.status}` : ""}</small>
                    </span>
                    <span style={{ textAlign: "right" }}>
                      <strong style={{ display: "block", fontSize: 13 }}>Bill BDT {bill.amount.toLocaleString("en-BD")}</strong>
                      <small style={{ display: "block", marginTop: 4, color: bill.discount > 0.009 ? "#b51f2e" : "#68766f", fontWeight: 800 }}>
                        {bill.discount > 0.009 ? `Discount BDT ${bill.discount.toLocaleString("en-BD")} · ` : ""}Net BDT {bill.netAmount.toLocaleString("en-BD")}
                      </small>
                    </span>
                  </button>
                );
              })}
              {!billOptions.length && <div style={{ padding: 18, textAlign: "center", color: "#7a8781" }}>No individual bill entries are available for generation.</div>}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "14px 22px 20px", borderTop: "1px solid rgba(140,160,155,.20)" }}>
              <button className={styles.printButton} type="button" onClick={() => setSingleBillOpen(false)}>Cancel</button>
              <button className={styles.printButton} type="button" onClick={() => void generateSingleBill()} disabled={!singleBillSelection || generatingSingleBill}>{generatingSingleBill ? "Verifying and Archiving…" : "Generate Selected Bill"}</button>
            </div>
          </section>
        </div>
      )}

      {result && reconciliation && !singleBillPrint && <InvoicePaymentReconciliationPanel data={reconciliation} />}
      {result && !singleBillPrint && !fixedProjectId && (
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, flexWrap: "wrap", fontSize: 12, marginTop: 12 }}>
          <Link href={`/admin/finance/allocation-corrections?projectId=${encodeURIComponent(result.id)}`}>Allocation Correction Center</Link>
          <Link href="/admin/finance/integrity">Finance Integrity Review</Link>
          <Link href="/admin/finance/adjustments">Credit / Debit Notes</Link>
        </div>
      )}
      {result && commercial && !singleBillPrint && (
        <section style={{ marginTop: 24, padding: 18, border: "1px solid var(--border, #cbd5d1)", borderRadius: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
            <div><span style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", color: "#b51f2e" }}>CONTRACT BILLING · {commercial.contractStatus}</span><h2 style={{ fontSize: 18, fontWeight: 850, margin: "5px 0" }}>Contracted services & upcoming bills</h2><p style={{ fontSize: 12, margin: 0, opacity: .72 }}>Proposal {commercial.proposalCode || "—"} · These are contract values, not issued invoices or received payments.</p></div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(125px,1fr))", gap: 9, margin: "16px 0" }}>
            {([["Contract",commercial.totals.contract],["Issued",commercial.totals.billed],["Paid",commercial.totals.paid],["Current due",commercial.totals.due],["Not yet billed",commercial.totals.unbilled]] as [string,number][]).map(([label,value])=><div key={label} style={{ padding: 12, borderRadius: 9, background: "var(--surface-muted,rgba(120,130,125,.08))" }}><small style={{ display:"block",opacity:.68 }}>{label}</small><strong style={{ display:"block",fontSize:16,marginTop:4 }}>৳{Number(value||0).toLocaleString("en-BD",{maximumFractionDigits:2})}</strong></div>)}
          </div>
          <div style={{ overflowX: "auto" }}><table style={{ width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:760 }}><thead><tr>{["Service","Workflow","Contract","Issued","Paid","Due","Unbilled","Next milestone"].map(h=><th key={h} style={{ textAlign:"left",padding:"9px 8px",borderBottom:"1px solid var(--border, #cbd5d1)",whiteSpace:"nowrap" }}>{h}</th>)}</tr></thead><tbody>{commercial.services.map((service,index)=><tr key={service.serviceName+"-"+index}><td style={{padding:"10px 8px",fontWeight:700}}>{service.serviceName}</td><td style={{padding:"10px 8px"}}>{service.workflowStatus}</td>{[service.contractNet,service.billed,service.paid,service.due,service.unbilled].map((value,i)=><td key={i} style={{padding:"10px 8px",whiteSpace:"nowrap"}}>৳{Number(value||0).toLocaleString("en-BD",{maximumFractionDigits:2})}</td>)}<td style={{padding:"10px 8px"}}>{service.nextBilling ? <><strong>{service.nextBilling.milestone}</strong><div style={{opacity:.7}}>৳{service.nextBilling.amount.toLocaleString("en-BD")} · {service.nextBilling.status}</div></> : "—"}</td></tr>)}</tbody></table></div>
          <p style={{ margin:"12px 0 0",fontSize:11,opacity:.68 }}>Only issued bills create receivables. Contract and unbilled amounts are displayed separately and are not counted as paid, due, or revenue.</p>
        </section>
      )}
      {visibleBilling && <ProjectBillingDocument result={visibleBilling} verificationUrl={singleBillPrint ? singleBillVerificationUrl : verificationUrl} verificationError={verificationError} dueOnly={visibleBilling.document?.kind === "due"} />}
      {result && invoiceRevisions.length > 0 && !singleBillPrint && (
        <section style={{ marginTop: 24, padding: 16, border: "1px solid var(--border, #cbd5d1)", borderRadius: 12 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>Invoice Revisions & Financial Corrections</h2>
          <p style={{ fontSize: 12, marginBottom: 12 }}>Credit/debit notes and separately approved allocation corrections are listed without replacing the original issued invoice snapshot.</p>
          <div style={{ display: "grid", gap: 8 }}>
            {invoiceRevisions.map((revision, index) => (
              <div key={revision.reference + "-" + index} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 9, padding: 10, border: "1px solid var(--border, #cbd5d1)", borderRadius: 8, fontSize: 12 }}>
                <div><strong>{revision.kind} · {revision.reference}</strong><div>{revision.billCode} · {revision.date ? new Date(revision.date).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" }) : "—"} · {revision.actor || "LAND VIEW"}</div><small>{revision.reason || "Reason not recorded"}</small></div>
                <div style={{ textAlign: "right" }}><strong>৳{Number(revision.amount || 0).toLocaleString("en-BD", { maximumFractionDigits: 2 })}</strong><div>{revision.status}</div></div>
              </div>
            ))}
          </div>
        </section>
      )}
      {result && invoiceHistory.length > 0 && !singleBillPrint && (
        <section style={{ marginTop: 24, padding: 16, border: "1px solid var(--border, #cbd5d1)", borderRadius: 12 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>Billing Document History</h2>
          <p style={{ fontSize: 12, marginBottom: 12 }}>Archived invoice and statement snapshots record each generated document and its balance at that time.</p>
          <div style={{ display: "grid", gap: 8 }}>
            {invoiceHistory.map((entry) => (
              <div key={entry.id} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 9, padding: 10, border: "1px solid var(--border, #cbd5d1)", borderRadius: 8, fontSize: 12 }}>
                <div><strong>{entry.invoiceCode || entry.billCode}</strong><div>{entry.documentKind === "single" ? "Single Invoice" : entry.documentKind === "due" ? "Due Statement" : "Project Statement"} · {entry.generatedAt ? new Date(entry.generatedAt).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" }) : "—"} · {entry.actor}</div></div>
                <div style={{ textAlign: "right" }}>Net ৳{entry.net.toLocaleString("en-BD")} · Paid ৳{entry.paid.toLocaleString("en-BD")}<div style={{ fontWeight: 800 }}>Due ৳{entry.due.toLocaleString("en-BD")}</div></div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
