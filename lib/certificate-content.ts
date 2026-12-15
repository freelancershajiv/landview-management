export const certificateCompanyName = "LAND VIEW Architects & Engineers";

/** Correct only known former firm labels, without altering unrelated text. */
export function normalizeCertificateCompanyName(value: string) {
  return String(value ?? "").replace(/\bLAND VIEW\s*(?:[—–-]\s*)?(?:Engineering\s*&\s*Architectural Consultancy|Engineers?\s*(?:&|and)\s*Architects|Architects\s*(?:&|and)\s*Engineers)\b/gi, certificateCompanyName);
}

/** Presentation-only list normalization; never modify the signed statement. */
export function formatCertificateLines(lines: string[]) {
  const result: string[] = [];
  let inDuties = false;
  const explicit = /^[•●▪◆◇♦◦]\s*|^[-*]\s+/;
  const numbered = /^\d{1,2}[.)]\s+/;
  const dutyVerb = /^(?:Managing|Supervising|Coordinating|Maintaining|Preparing|Monitoring|Conducting|Assisting|Reviewing|Carrying out|Ensuring|Inspecting|Overseeing|Performing|Supporting|Checking|Developing|Organizing|Organising|Documenting|Providing|Recording|Reporting|Following|Handling|Operating|Implementing|Executing|Participating|Attending|Verifying|Designing|Drafting|Collecting|Measuring|Planning|Training)\b/i;
  const heading = /\b(?:duties(?:\s+and\s+responsibilities)?|responsibilities|tasks|activities)\s+(?:included|include|were as follows|are as follows)\s*:\s*$/i;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (!inDuties) result.push("");
      continue;
    }
    if (heading.test(line)) {
      inDuties = true;
      result.push(line);
      continue;
    }
    if (explicit.test(line) || (inDuties && numbered.test(line))) {
      while (result.at(-1) === "") result.pop();
      result.push("• " + line.replace(explicit, "").replace(inDuties ? numbered : /$^/, ""));
      continue;
    }
    if (inDuties && dutyVerb.test(line)) {
      result.push("• " + line);
      continue;
    }
    if (inDuties) {
      inDuties = false;
      if (result.at(-1)?.startsWith("• ")) result.push("");
    }
    result.push(line);
  }
  return result;
}

/** Preserve entered wording; avoid prepending a second employment statement. */
export function certificateContent(record: { description: string }) {
  const value = String(record.description || "").trim().replace(/\s+[•●▪]\s*/g, "\n• ");
  const lines = formatCertificateLines(value.split(/\r?\n/).map(line => line.trim()));
  if (/^this\s+is\s+to\s+certify\b/i.test(value)) {
    return { opening: "complete" as const, continuation: "", lines };
  }
  if (/^(?:has\s+(?:been\s+serving|served)|is\s+(?:serving|employed)|served|was\s+employed)\b/i.test(value)) {
    // A legacy statement may place the tenure and duties in one paragraph.
    const match = value.match(/^([\s\S]*?[.!?])(?:\s+(?=[A-Z])|$)/);
    const continuation = match ? match[1] : lines[0];
    const rest = value.slice(continuation.length).trim();
    return { opening: "continuation" as const, continuation, lines: rest ? formatCertificateLines(rest.split(/\r?\n/).map(line => line.trim())) : [] };
  }
  return { opening: "generated" as const, continuation: "", lines };
}
