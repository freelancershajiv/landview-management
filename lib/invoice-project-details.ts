// Invoice metadata only: do not change project records or convert stored units.
type ProjectInvoiceFields = {
  Floors?: unknown;
  Plot_Area?: unknown;
  Number_of_Stories?: unknown;
  Project_Area?: unknown;
};

function positiveNumber(value: unknown): string {
  const raw = String(value ?? "").trim();
  return /^\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(Number(raw)) && Number(raw) > 0 ? raw : "";
}

function legacyStory(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (positiveNumber(raw)) return raw;
  return /^(?:(?:[gb]\s*\+\s*)?[1-9]\d*\s*(?:story|stories|storied|storey|storeys|storeid)|[gb]\s*\+\s*[1-9]\d*|duplex)$/i.test(raw) ? raw : "";
}

function legacyLandArea(value: unknown): string {
  const raw = String(value ?? "").trim();
  // Require a land unit in the legacy public area field. Bare square footage
  // may describe building area, not the plot. Retain combined units as saved.
  const match = raw.match(/^(?:(\d+(?:\.\d+)?)\s*(?:sq\.?\s*ft\.?|sqft|sft)\s*[-–—/]\s*)?(\d+(?:\.\d+)?)\s*(?:decimals?|decim|deimal|shotok|shatak|satak|katha|bigha|acres?)$/i);
  return match && Number(match[2]) > 0 && (!match[1] || Number(match[1]) > 0) ? raw : "";
}

export function invoiceProjectDetails(project: ProjectInvoiceFields) {
  return {
    floor: positiveNumber(project.Floors) || legacyStory(project.Number_of_Stories),
    area: positiveNumber(project.Plot_Area) || legacyLandArea(project.Project_Area),
  };
}
