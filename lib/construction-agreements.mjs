/** Print-only construction agreement policy. Never issue, certify, or allocate a bill here. */
export const agreementTypes = { slab: "Roof slab / structural works", finishing: "Monthly finishing works" };
export const parties = { owner: "Owner – LAND VIEW", contractor: "LAND VIEW – Labour contractor" };
export class AgreementInputError extends Error {
  constructor(message) { super(message); this.name = "AgreementInputError"; }
}
const fail = message => { throw new AgreementInputError(message); };
export function fileCode(value) {
  const m = String(value ?? "").trim().toUpperCase().match(/^(?:LV[\s_-]*)?0*(\d{1,8})$/);
  if (!m || Number(m[1]) <= 0) fail("Enter a valid File ID (e.g. LV-157).");
  return "LV-" + m[1].padStart(3, "0");
}
const clean = (v, max, label, required = true) => {
  const text = String(v ?? "").replace(/\r\n/g, "\n").trim();
  if (text.length > max || (required && !text) || /[\x00-\x08\x0b-\x1f\x7f]/.test(text)) fail("Check " + label + ".");
  return text;
};
const number = (v, min, max, label) => {
  if (!/^\d+(?:\.\d{1,3})?$/.test(String(v ?? ""))) fail("Enter a valid " + label + ".");
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) fail("Check " + label + ".");
  return n;
};
const date = (v, label) => {
  const s = clean(v, 10, label);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0,10) !== s) fail("Enter a valid " + label + ".");
  return s;
};
export const roundMoney = n => Math.round((n + Number.EPSILON) * 100) / 100;
export function validateSelection(party, kind) {
  if (!Object.hasOwn(parties, party) || !Object.hasOwn(agreementTypes, kind)) fail("Choose the parties and type of work.");
}
export function parseAgreement(form) {
  const party = form.get("party"), kind = form.get("kind"), print = form.get("print");
  validateSelection(party, kind);
  if (!["proposal","deed","both"].includes(print)) fail("Choose a document to print.");
  const source = clean(form.get("source"), 120, "billing reference");
  if (source === "unbilled" && (party !== "owner" || print !== "proposal")) fail("A deed must be linked to a registered bill or contractor contract.");
  const unit = clean(form.get("unit"), 80, kind === "slab" ? "roof / floor name" : "billing month");
  if (kind === "finishing" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(unit)) fail("Choose a valid finishing month.");
  const start = date(form.get("start"), "start date"), end = date(form.get("end"), "completion date");
  if (start > end) fail("Completion cannot precede commencement.");
  if (kind === "finishing" && (!start.startsWith(unit) || !end.startsWith(unit))) fail("The work dates must be within the selected billing month.");
  const materials = form.get("materials");
  if (!["engaging","executing","split"].includes(materials)) fail("Choose the material responsibility.");
  const scope = clean(form.get("scope"), 550, "included works");
  const exclusions = clean(form.get("exclusions"), 240, "exclusions", false);
  const materialDetails = clean(form.get("materialDetails"), 220, "material responsibility details", materials === "split");
  const counterpartyAddress = clean(form.get("counterpartyAddress"), 180, "counterparty address");
  const reference = clean(form.get("reference"), 50, "document reference");
  if (!/^[A-Za-z0-9][A-Za-z0-9 /._-]*$/.test(reference)) fail("Document reference may use letters, numbers, spaces, slash, dot, underscore and hyphen.");
  const retention = number(form.get("retention"), 0, 100, "retention percentage");
  const dueDays = number(form.get("dueDays"), 0, 365, "payment days");
  const defects = number(form.get("defects"), 0, 3650, "defect correction days");
  if (!Number.isInteger(dueDays) || !Number.isInteger(defects)) fail("Use whole days.");
  if (form.get("confirmed") !== "yes") fail("Confirm that the selected source and scope match the agreed work.");
  return { project: fileCode(form.get("project")), party, kind, print, source, unit, start, end, scope, exclusions, materials, materialDetails, counterpartyAddress, reference, retention, dueDays, defects,
    quantity: party === "contractor" ? number(form.get("quantity"), .001, 100000000, "work quantity") : 1,
    proposedAmount: source === "unbilled" ? roundMoney(number(form.get("proposedAmount"), .01, 1000000000, "proposed amount")) : 0 };
}
/** Source selection is restricted to the already scoped, freshly read database rows. */
export function resolveAgreement(input, sources) {
  if (input.source === "unbilled") {
    if (input.party !== "owner" || input.print !== "proposal") fail("A registered source is required for a deed.");
    return { amount: input.proposedAmount, reference: "Unbilled proposal – no invoice issued", rateText: "Proposed fixed amount", counterparty: "", description: "Proposed construction works" };
  }
  const matches = sources.filter(s => s.id === input.source);
  if (matches.length !== 1) fail("The selected billing record is unavailable for this project. Reload and select again.");
  const s = matches[0];
  if (s.party !== input.party) fail("The selected source belongs to a different party type.");
  if (input.party === "owner") {
    if (!Number.isFinite(s.amount) || s.amount <= 0) fail("The selected bill has no positive effective value.");
    return { amount: roundMoney(s.amount), reference: s.reference, rateText: "Fixed value of selected bill", counterparty: "", description: s.label };
  }
  if (!(Number.isFinite(s.rate) && s.rate > 0 && Number.isFinite(s.quantity) && s.quantity > 0) || input.quantity > s.quantity) fail("The work quantity exceeds the configured contract or the rate is missing.");
  if (!s.counterparty || !s.unit) fail("The contractor's name and billing unit are required.");
  const amount = roundMoney(input.quantity * s.rate);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) fail("The calculated work amount is outside the supported range.");
  return { amount, reference: s.reference, rateText: input.quantity + " " + s.unit + " × BDT " + s.rate.toLocaleString("en-BD", {minimumFractionDigits:2,maximumFractionDigits:3}), counterparty: s.counterparty, description: s.label };
}
