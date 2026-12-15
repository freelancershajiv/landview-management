import { deflateRawSync, inflateRawSync } from "node:zlib";
import { createHmac, timingSafeEqual } from "node:crypto";

export type CertificateType = "project" | "employee" | "intern" | "building";

export type CertificatePayload = {
  v: 1;
  id: string;
  t: CertificateType;
  n: string;
  a: string;
  p: string;
  s: string;
  r: string;
  d: string;
  f?: string;
  m?: string;
  nid?: string;
  institution?: string;
  department?: string;
  studentId?: string;
  supervisor?: string;
  trainingArea?: string;
  serviceFrom?: string;
  serviceTo?: string;
  i: string;
  x?: string;
};

function secret() {
  const value = process.env.LAND_VIEW_VERIFICATION_SECRET || process.env.LAND_VIEW_PROXY_SECRET || "";
  if (!value) throw new Error("LAND_VIEW_VERIFICATION_SECRET is not configured.");
  return value;
}

function encode(value: string) {
  return "z_" + deflateRawSync(Buffer.from(value, "utf8")).toString("base64url");
}

function decode(value: string) {
  return value.startsWith("z_")
    ? inflateRawSync(Buffer.from(value.slice(2), "base64url"), { maxOutputLength: 32768 }).toString("utf8")
    : Buffer.from(value, "base64url").toString("utf8");
}

function clean(value: unknown, max = 240) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

export function signCertificate(input: Omit<CertificatePayload, "v">) {
  const payload: CertificatePayload = {
    v: 1,
    id: clean(input.id, 48).toUpperCase(),
    t: input.t,
    n: clean(input.n, 120),
    a: clean(input.a, 220),
    p: clean(input.p, 120),
    s: clean(input.s, 140),
    r: clean(input.r, 80),
    d: String(input.d ?? "").trim().replace(/\r\n?/g, "\n"),
    ...(input.f ? { f: clean(input.f, 120) } : {}),
    ...(input.m ? { m: clean(input.m, 120) } : {}),
    ...(input.nid ? { nid: clean(input.nid, 40) } : {}),
    ...(input.institution ? { institution: clean(input.institution, 180) } : {}),
    ...(input.department ? { department: clean(input.department, 160) } : {}),
    ...(input.studentId ? { studentId: clean(input.studentId, 80) } : {}),
    ...(input.supervisor ? { supervisor: clean(input.supervisor, 140) } : {}),
    ...(input.trainingArea ? { trainingArea: clean(input.trainingArea, 300) } : {}),
    ...(input.serviceFrom ? { serviceFrom: clean(input.serviceFrom, 20) } : {}),
    ...(input.serviceTo ? { serviceTo: clean(input.serviceTo, 20) } : {}),
    i: clean(input.i, 40),
    ...(input.x ? { x: clean(input.x, 40) } : {}),
  };

  if (payload.d.length > 3000) throw new Error("Certificate statement exceeds 3,000 characters.");
  if (!/^LVC-[A-Z]{3}-\d{8}-[A-Z0-9]{6}$/.test(payload.id)) throw new Error("Invalid certificate ID.");
  if (!["project", "employee", "intern", "building"].includes(payload.t)) throw new Error("Invalid certificate type.");
  if (!payload.n) throw new Error("Certificate name is required.");
  if (!payload.i) throw new Error("Issue date is required.");

  const body = encode(JSON.stringify(payload));
  const signature = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export function verifyCertificate(token: string): CertificatePayload | null {
  const [body, signature, extra] = String(token || "").split(".");
  if (!body || !signature || extra) return null;

  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(decode(body)) as CertificatePayload;
    if (payload?.v !== 1) return null;
    if (!/^LVC-[A-Z]{3}-\d{8}-[A-Z0-9]{6}$/.test(String(payload.id || ""))) return null;
    if (!["project", "employee", "intern", "building"].includes(String(payload.t || ""))) return null;
    if (!String(payload.n || "").trim() || !String(payload.i || "").trim()) return null;
    return payload;
  } catch {
    return null;
  }
}


// Version 2 links carry only a signed registry reference. The original v1
// signed certificate remains in D1 and is verified before any details are shown.
// Domain separation and a 128-bit HMAC tag keep the URL short without exposing
// the certificate holder's details or accepting unsigned certificate IDs.
function referenceSignature(id: string) {
  return createHmac("sha256", secret()).update("landview-certificate-reference/v2:" + id).digest().subarray(0, 16).toString("base64url");
}

export function signCertificateReference(certificateId: string) {
  const id = String(certificateId || "").trim().toUpperCase();
  if (!/^LVC-(?:EMP|INT|PRJ|BLD)-\d{8}-[A-Z0-9]{6}$/.test(id)) throw new Error("Invalid certificate ID.");
  return "c2." + id.slice(4) + "." + referenceSignature(id);
}

export function verifyCertificateReference(token: string): string | null {
  const match = /^c2\.((?:EMP|INT|PRJ|BLD)-\d{8}-[A-Z0-9]{6})\.([A-Za-z0-9_-]{22})$/.exec(String(token || ""));
  if (!match) return null;
  const id = "LVC-" + match[1];
  const supplied = Buffer.from(match[2], "ascii");
  const expected = Buffer.from(referenceSignature(id), "ascii");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected) ? id : null;
}
