import { createHmac, timingSafeEqual } from "node:crypto";

export type ProjectVerificationPayload = {
  version: 4;
  fileId: string;
};
export type InvoiceVerificationPayload = {
  version: 5;
  fileId: string;
  billCode: string;
};

export type MasterInvoiceVerificationPayload = { version: 6; fileId: string; category: "engineering"|"other"|"supervision" };

export function signMasterInvoiceVerification(fileId:string,category:MasterInvoiceVerificationPayload["category"]) {
  const f=fileId.trim().toUpperCase();
  if(!/^LV-\d+$/.test(f)||!["engineering","other","supervision"].includes(category))throw Error("Invalid master invoice.");
  const body=encode(JSON.stringify({v:6,f,c:category}));
  return body+"."+signatureFor(body);
}

function secret() {
  const value = process.env.LAND_VIEW_VERIFICATION_SECRET || process.env.LAND_VIEW_PROXY_SECRET || "";
  if (!value) throw new Error("LAND_VIEW_VERIFICATION_SECRET is not configured.");
  return value;
}

function encode(value: string) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decode(value: string) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function signatureFor(body: string) {
  return createHmac("sha256", secret()).update(body).digest("base64url");
}

export function signProjectVerification(fileId: string) {
  const normalized = String(fileId || "").trim().toUpperCase();
  if (!/^LV-\d+$/.test(normalized)) throw new Error("Invalid File ID.");

  // Deterministic project-only payload: every invoice for one project receives
  // exactly the same QR. Billing figures are intentionally NOT embedded here.
  const body = encode(JSON.stringify({ v: 4, f: normalized }));
  return `${body}.${signatureFor(body)}`;
}

export function signBillVerification(fileId: string, billCode: string) {
  const normalizedFile = String(fileId || "").trim().toUpperCase();
  const normalizedBill = String(billCode || "").trim().toUpperCase();
  if (!/^LV-\d+$/.test(normalizedFile) || !/^BILL-[A-Z0-9-]{5,100}$/.test(normalizedBill)) {
    throw new Error("Invalid invoice or bill identifier.");
  }
  const body = encode(JSON.stringify({ v: 5, f: normalizedFile, b: normalizedBill }));
  return `${body}.${signatureFor(body)}`;
}

export function verifyProjectVerification(token: string): ProjectVerificationPayload | InvoiceVerificationPayload | MasterInvoiceVerificationPayload | null {
  const [body, signature, extra] = String(token || "").split(".");
  if (!body || !signature || extra) return null;

  const expected = signatureFor(body);
  const suppliedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (suppliedBuffer.length !== expectedBuffer.length || !timingSafeEqual(suppliedBuffer, expectedBuffer)) return null;

  try {
    const payload = JSON.parse(decode(body)) as any;

    if(payload?.v===6){
      const fileId=String(payload.f||"").trim().toUpperCase(),category=payload.c;
      if(!/^LV-\d+$/.test(fileId)||!["engineering","other","supervision"].includes(category))return null;
      return {version:6,fileId,category};
    }
    // Individually signed invoice QR: project and immutable bill identifier.
    // Amounts remain live and are read from canonical allocations, never the token.
    if (Number(payload?.v) === 5) {
      const fileId = String(payload?.f || "").trim().toUpperCase();
      const billCode = String(payload?.b || "").trim().toUpperCase();
      if (!/^LV-\d+$/.test(fileId) || !/^BILL-[A-Z0-9-]{5,100}$/.test(billCode)) return null;
      return { version: 5, fileId, billCode };
    }

    // Current permanent project QR.
    if (Number(payload?.v) === 4) {
      const fileId = String(payload?.f || "").trim().toUpperCase();
      if (!/^LV-\d+$/.test(fileId)) return null;
      return { version: 4, fileId };
    }

    // Backward compatibility: previously printed snapshot QRs (v3) and the
    // earlier project-only QRs (v1/v2) now resolve to the SAME live project page.
    // Snapshot amounts are deliberately ignored so an old invoice QR still shows
    // the project's current billing when scanned today.
    if (Number(payload?.v) === 3) {
      const fileId = String(payload?.f || "").trim().toUpperCase();
      if (!/^LV-\d+$/.test(fileId)) return null;
      return { version: 4, fileId };
    }

    const fileId = String(payload?.fileId || "").trim().toUpperCase();
    if (![1, 2].includes(Number(payload?.version)) || !/^LV-\d+$/.test(fileId)) return null;
    return { version: 4, fileId };
  } catch {
    return null;
  }
}

// Separate namespace protects historical project/invoice QR payloads.
export function signDueBillVerification(id:string) {
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error("Invalid Due Bill ID.");
  const body=encode("due:"+id.toLowerCase());
  return body+"."+signatureFor(body);
}
export function verifyDueBillVerification(token:string) {
  const [body,sig,extra]=token.split(".");
  if(!body||!sig||extra)return null;
  const expected=Buffer.from(signatureFor(body)),actual=Buffer.from(sig);
  if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;
  const value=decode(body);
  return /^due:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)?value.slice(4):null;
}
