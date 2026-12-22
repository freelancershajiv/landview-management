import { groupWait } from "@/lib/site-visit-recovery";
import { employeeWhatsAppIdentity, normalizeWhatsAppPhone } from "@/lib/employee-whatsapp-identity";
import { normalizeProjectCode, selectRows, updateRows } from "@/lib/supabase-data";

type SiteVisitWhatsAppMedia = {
  kind?: "visit" | "problem";
  mimeType?: string;
  base64?: string;
  caption?: string;
};

export type SiteVisitWhatsAppPayload = {
  visitId: string;
  projectId: string;
  projectName?: string;
  projectLocation?: string;
  employeeId?: string;
  employeeName?: string;
  senderEmployeeId?: string;
  visitDate?: string;
  purpose?: string;
  problemDetails?: string;
  actionRequired?: string;
  notes?: string;
  locationLatitude?: number | null;
  locationLongitude?: number | null;
  locationAccuracyM?: number | null;
  locationDistanceM?: number | null;
  locationVerificationStatus?: string;
  visitPhotoUrl?: string;
  problemPhotoUrl?: string;
  visitPhotoBase64?: string;
  visitPhotoMimeType?: string;
  problemPhotoBase64?: string;
  problemPhotoMimeType?: string;
  mediaItems?: SiteVisitWhatsAppMedia[];
  recovery?: boolean;
};

export type SiteVisitWhatsAppResult = {
  status: "sent" | "queued" | "skipped" | "failed" | "review";
  messageId?: string;
  mediaCount?: number;
  reason?: string;
  client?: ClientSiteVisitResult;
  preSendTimeout?: true;
};

export type ClientSiteVisitResult = { projectGroup?: boolean; status: "sent" | "queued" | "skipped" | "failed" | "suppressed" | "review"; reason?: string };

function text(value: unknown, max = 600) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

function displayDate(value: unknown) {
  const raw = text(value, 40);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return raw;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (!Number.isFinite(date.getTime())) return raw;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

function addLine(lines: string[], label: string, value: unknown, max = 600) {
  const cleaned = text(value, max);
  if (cleaned) lines.push(`*${label}:* ${cleaned}`);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mediaCaption(payload: SiteVisitWhatsAppPayload, kind: "visit" | "problem", index: number, total: number) {
  const label = kind === "problem" ? "Site Problem Photo" : "Site Visit Photo";
  const icon = kind === "problem" ? "⚠️" : "📷";
  const sequence = total > 1 ? ` · ${index + 1}/${total}` : "";
  return `${icon} LAND VIEW ${label}${sequence} · ${text(payload.projectId, 80)} · ${text(payload.visitId, 120)}`.slice(0, 700);
}

function directMedia(payload: SiteVisitWhatsAppPayload) {
  const provided = Array.isArray(payload.mediaItems) ? payload.mediaItems : [];
  if (provided.length > 8 || provided.some(item => !String(item?.base64 || "").trim())) throw new Error("Incomplete or excessive Site Visit attachments; nothing was sent.");

  if (provided.length) {
    const total = provided.length;
    return provided.map((item, index) => {
      const kind = item.kind === "problem" ? "problem" : "visit";
      return {
        mimeType: text(item.mimeType || "image/jpeg", 80).toLowerCase(),
        base64: String(item.base64 || "").trim(),
        caption: text(item.caption, 700) || mediaCaption(payload, kind, index, total),
      };
    });
  }

  const media: Array<{ mimeType: string; base64: string; caption: string }> = [];
  const visitBase64 = String(payload.visitPhotoBase64 || "").trim();
  if (visitBase64) {
    media.push({
      mimeType: text(payload.visitPhotoMimeType || "image/jpeg", 80).toLowerCase(),
      base64: visitBase64,
      caption: mediaCaption(payload, "visit", 0, 1),
    });
  }
  const problemBase64 = String(payload.problemPhotoBase64 || "").trim();
  if (problemBase64) {
    media.push({
      mimeType: text(payload.problemPhotoMimeType || "image/jpeg", 80).toLowerCase(),
      base64: problemBase64,
      caption: mediaCaption(payload, "problem", media.length, 2),
    });
  }
  return media;
}

export function formatSiteVisitWhatsAppMessage(payload: SiteVisitWhatsAppPayload) {
  const projectCode = text(payload.projectId, 80) || "Project";
  const lines: string[] = [`🏗️ *Site Visit | ${projectCode}*`, ""];

  addLine(lines, "Date", displayDate(payload.visitDate), 40);
  addLine(lines, "Visited By", [text(payload.employeeName, 180), text(payload.employeeId, 80)].filter(Boolean).join(" · "), 280);
  addLine(lines, "Purpose", payload.purpose, 500);
  addLine(lines, "Problem", payload.problemDetails, 750);
  addLine(lines, "Action", payload.actionRequired, 750);
  addLine(lines, "Notes", payload.notes, 600);

  const verification = text(payload.locationVerificationStatus, 80);
  const distance = Number(payload.locationDistanceM);
  const accuracy = Number(payload.locationAccuracyM);
  const locationParts = [
    verification === "VERIFIED" ? "✅ Verified" : verification,
    Number.isFinite(distance) ? `${Math.round(distance)} m from site` : "",
    Number.isFinite(accuracy) ? `GPS ±${Math.round(accuracy)} m` : "",
  ].filter(Boolean);
  if (locationParts.length) addLine(lines, "Location", locationParts.join(" · "), 300);

  if (Number.isFinite(Number(payload.locationLatitude)) && Number.isFinite(Number(payload.locationLongitude))) {
    const lat = Number(payload.locationLatitude);
    const lon = Number(payload.locationLongitude);
    lines.push(`📍 https://maps.google.com/?q=${lat},${lon}`);
  }

  const hasDirectMedia = directMedia(payload).length > 0;
  if (!hasDirectMedia && !payload.visitPhotoBase64) {
    const visitPhotoUrl = text(payload.visitPhotoUrl, 1000);
    if (visitPhotoUrl) lines.push(`📷 Site Photo: ${visitPhotoUrl}`);
  }
  if (!hasDirectMedia && !payload.problemPhotoBase64) {
    const problemPhotoUrl = text(payload.problemPhotoUrl, 1000);
    if (problemPhotoUrl) lines.push(`⚠️ Problem Photo: ${problemPhotoUrl}`);
  }

  return lines.join("\n").slice(0, 4000);
}

export function formatClientSiteVisitMessage(payload: SiteVisitWhatsAppPayload) {
  const lines = [
    "🏗️ *LAND VIEW — PROJECT UPDATE*",
    `A new Site Visit has been recorded for *${text(payload.projectId, 80)}${payload.projectName ? ` — ${text(payload.projectName, 180)}` : ""}*.`,
  ];
  addLine(lines, "Visit Date", displayDate(payload.visitDate), 40);
  addLine(lines, "Purpose", payload.purpose, 400);
  addLine(lines, "Observation", payload.problemDetails, 600);
  addLine(lines, "Action Required", payload.actionRequired, 600);
  if (payload.senderEmployeeId) {
    addLine(lines, "Visited by", payload.senderEmployeeId, 80);
    addLine(lines, "Visit reference", payload.visitId, 120);
  } else lines.push("", "Reply *2* for the latest Site Visit or *menu* for more options.");
  lines.push("_LAND VIEW Architects & Engineers_");
  return lines.join("\n").slice(0, 4000);
}

async function projectQueueRequest(token: string, input: Record<string, unknown>) {
  const url = "https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-whatsapp-project-queue";
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-land-view-bot-token": token,
    },
    body: JSON.stringify({ action: "projectQueue", ...input }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const json = await response.json().catch(() => null) as any;
  if (!response.ok || !json?.success) {
    throw new Error(text(json?.error || `WhatsApp project queue returned HTTP ${response.status}.`, 500));
  }
  return json.data as any;
}

async function wakeBot(token: string, path = "/wake") {
  const base = String(process.env.WHATSAPP_BOT_URL || "").trim().replace(/\/+$/, "");
  if (!base) return;
  try {
    await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "x-land-view-bot-token": token },
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
    });
  } catch {
    // Render free instances can need longer than the request timeout to wake up.
    // Messages are already stored durably in Supabase, so a wake timeout is safe.
  }
}

function canonicalClientPhone(value: unknown) {
  let digits = text(value, 100).replace(/\D/g, "");
  if (/^01\d{9}$/.test(digits)) digits = "88" + digits;
  else if (/^1\d{9}$/.test(digits)) digits = "880" + digits;
  else if (digits.startsWith("00")) digits = digits.slice(2);
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : "";
}

export function clientSiteVisitDeliveryStatus(project: Record<string, any> | undefined, outbox?: Record<string, any>) {
  if (outbox?.status === "sent" || outbox?.sent_at || outbox?.provider_message_id) return "sent";
  if (outbox?.status === "pending" || outbox?.status === "sending") return outbox.status;
  if (outbox?.status === "failed") return "failed";
  if (outbox?.status === "suppressed") return "suppressed";
  if (outbox?.status === "review") return "review";
  if (!project) return "unverified";
  if (project.whatsapp_updates_enabled !== true) return "disabled";
  const checked = canonicalClientPhone(project.whatsapp_checked_phone);
  const current = canonicalClientPhone(project.phone_number_snapshot);
  if (project.whatsapp_number_status === "inactive" && checked && checked === current) return "inactive";
  return outbox?.status === "failed" ? "failed" : outbox ? "unverified" : "missing";
}

export async function queueClientSiteVisitUpdate(payload: SiteVisitWhatsAppPayload, options: { retryFailed?: boolean } = {}): Promise<ClientSiteVisitResult> {
  try {
    const token = String(process.env.WHATSAPP_BOT_API_TOKEN || "").trim();
    if (!token) return { status: "failed", reason: "Client WhatsApp bot token is not configured." };
    const projectCode = normalizeProjectCode(text(payload.projectId, 80));
    const dedupeKey = "client-site-visit:" + text(payload.visitId, 120);
    const project = (await selectRows("projects", { filters: { project_code: projectCode }, limit: 1 }))[0];
    const [existing] = await selectRows("whatsapp_client_outbox", {
      select: "id,status,to_jid,updated_at,sent_at,provider_message_id,last_error,retry_safe",
      filters: { dedupe_key: dedupeKey }, limit: 1,
    });
    const state = clientSiteVisitDeliveryStatus(project, existing);
    if (state === "sent") return { status: "sent" };
    if (state === "pending" || state === "sending") { await wakeBot(token, "/client/wake"); return { status: "queued" }; }
    if (state === "suppressed") return { status: "suppressed", reason: "Suppressed by the notification policy." };
    if (state === "review") return { status: "skipped", reason: "Client delivery outcome uncertain. Review required; do not resend." };
    if (state === "disabled" || state === "inactive" || state === "unverified") return { status: "skipped", reason: "Client WhatsApp updates are disabled, inactive, or unavailable." };
    if (options.retryFailed) {
      const current = canonicalClientPhone(project?.phone_number_snapshot);
      const checked = canonicalClientPhone(project?.whatsapp_checked_phone);
      if (project?.whatsapp_number_status !== "active" || !current || current !== checked) {
        return { status: "failed", reason: "Verify the current project WhatsApp number before recovering this visit." };
      }
      if (!existing) {
        const [visit] = await selectRows("site_visits", { filters: { visit_code: text(payload.visitId,120) }, limit:1 });
        const verifiedAt=Date.parse(String(project?.whatsapp_number_checked_at||""));
        const createdAt=Date.parse(String(visit?.created_at||""));
        if (!Number.isFinite(verifiedAt)||!Number.isFinite(createdAt)||verifiedAt>createdAt) return {status:"skipped",reason:"Historical recipient verification is unavailable or occurred after the visit. Review before any new notification."};
      }
      if (existing) {
        if (existing.status !== "failed" || existing.retry_safe !== true || existing.to_jid !== current + "@s.whatsapp.net") {
          return { status: "failed", reason: "The previous recipient or delivery state has changed. Review it before resending." };
        }
        const now = new Date().toISOString();
        const rows = await updateRows("whatsapp_client_outbox", {
          id: existing.id, status: "failed", retry_safe: true, updated_at: existing.updated_at, sent_at: null, provider_message_id: null,
        }, { status: "pending", attempt_count: 0, next_attempt_at: now, last_error: null, updated_at: now });
        if (!rows.length) return { status: "failed", reason: "Client delivery changed during retry. Refresh before trying again." };
        await wakeBot(token, "/client/wake");
        return { status: "queued" };
      }
    } else if (existing) {
      return { status: "failed", reason: text(existing.last_error || "Existing client notification needs review.", 500) };
    }
    const result = await projectQueueRequest(token, {
      projectCode, message: formatClientSiteVisitMessage(payload), media: directMedia(payload),
      dedupeKey, source: "site-visit",
    });
    if (result?.status === "sent") return { status: "sent" };
    if (result?.status === "suppressed") return { status: "suppressed", reason: "Suppressed by the notification policy." };
    if (result?.status === "failed") return { status: "failed", reason: "Client notification needs retry." };
    await wakeBot(token, "/client/wake");
    return { status: "queued" };
  } catch (error: any) {
    const reason = text(error?.message || "Client WhatsApp update could not be queued.", 500);
    console.warn("[site-visit-client-whatsapp] queue failed", { visitId: text(payload.visitId, 120), message: reason });
    return { status: "failed", reason };
  }
}

export async function waitForEmployeeWhatsApp(
  base: string,
  token: string,
  employeeId: string,
  expectedPhone: string,
): Promise<{ ready: boolean; reason?: string }> {
  // Allow this employee's linked device to reconnect. If unavailable, fail
  // closed and keep the Site Visit retryable; never substitute the Admin account.
  const deadline = Date.now() + 75_000;
  let lastState = "";
  let lastError = "";

  while (Date.now() < deadline) {
    const remaining = deadline - Date.now();
    try {
      const response = await fetch(`${base}/employee/status?employeeId=${encodeURIComponent(employeeId)}`, {
        method: "GET",
        headers: { "x-land-view-bot-token": token },
        cache: "no-store",
        signal: AbortSignal.timeout(Math.max(1_500, Math.min(60_000, remaining))),
      });
      const json = await response.json().catch(() => null) as any;
      if ([401,403,423].includes(response.status) || json?.sendingPaused===true) {
        return { ready:false, reason:"Sender access unavailable or paused." };
      }
      lastState = text(json?.connection, 80);
      lastError = text(json?.error || json?.lastError, 500);

      if (response.ok && lastState === "open" && json?.paired === true) {
        const connectedEmployeeId = text(json?.employeeId, 120).toUpperCase();
        if (connectedEmployeeId !== employeeId) {
          return { ready: false, reason: `Sender mismatch: the WhatsApp session does not belong to ${employeeId}.` };
        }
        if (employeeId !== "EMP-0002" && (json?.sharedWithAdmin === true || json?.senderType === "admin-shared")) {
          return { ready: false, reason: `${employeeId} is incorrectly sharing the Admin WhatsApp session.` };
        }
        const connectedPhone = normalizeWhatsAppPhone(json?.phoneNumber);
        if (!connectedPhone) {
          return { ready: false, reason: `Cannot verify the WhatsApp number linked to ${employeeId}. Message blocked to protect sender identity.` };
        }
        if (connectedPhone !== expectedPhone) {
          return { ready: false, reason: `The WhatsApp number linked to ${employeeId} does not match the employee's registered mobile number. Re-pair the correct account before retrying.` };
        }
        return { ready: true };
      }
      if (lastState === "pairing") {
        return { ready: false, reason: "WhatsApp needs to be linked from the employee dashboard before Site Visit updates can be sent." };
      }
      if (lastState === "logged_out") {
        return { ready: false, reason: "The employee WhatsApp session is logged out. Reconnect it from the employee dashboard." };
      }
    } catch (error: any) {
      lastError = text(error?.message || "WhatsApp service is waking up.", 500);
    }

    if (Date.now() + 2_500 >= deadline) break;
    await sleep(2_500);
  }

  const detail = [lastState ? `state: ${lastState}` : "", lastError].filter(Boolean).join(" · ");
  return {
    ready: false,
    reason: detail
      ? `Employee WhatsApp did not become ready in time (${detail}).`
      : "Employee WhatsApp did not become ready in time.",
  };
}

async function sendFromEmployeeWhatsApp(
  token: string,
  groupInviteCode: string,
  payload: SiteVisitWhatsAppPayload,
  trustedIdentity?: {active:boolean;phone:string},
  beforeSend?:()=>Promise<boolean>,
): Promise<SiteVisitWhatsAppResult> {
  const base = String(process.env.WHATSAPP_BOT_URL || "").trim().replace(/\/+$/, "");
  const employeeId = text(payload.senderEmployeeId || payload.employeeId, 120).toUpperCase();
  if (!base) return { status: "failed", reason: "LAND VIEW WhatsApp service URL is not configured." };
  if (!employeeId) return { status: "failed", reason: "Employee ID is missing; Site Visit messages must never be sent using another employee's WhatsApp." };

  // Verify both employee identity and the linked WhatsApp mobile number.
  // A linked but different account must never publish another employee's visit.
  const { active, phone: expectedPhone } = trustedIdentity || await employeeWhatsAppIdentity(employeeId);
  if (!active) {
    return { status: "failed", reason: `WhatsApp sender ${employeeId} is not an active registered employee. No message was sent.` };
  }
  if (!expectedPhone) {
    return { status: "failed", reason: `Employee ${employeeId} has no valid registered WhatsApp mobile number. No message was sent.` };
  }

  const readiness = await waitForEmployeeWhatsApp(base, token, employeeId, expectedPhone);
  if (!readiness.ready) {
    if (readiness.reason?.startsWith("Employee WhatsApp did not become ready in time"))
      return {status:"failed",reason:groupWait,preSendTimeout:true};
    return { status: "failed", reason: `Site Visit was not sent: ${employeeId} WhatsApp is unavailable or unverified. ${readiness.reason || ""} Reconnect ${employeeId} and use Retry WhatsApp; the Admin account will not substitute.` };
  }

  const message = formatSiteVisitWhatsAppMessage(payload);
  const media = directMedia(payload);
  if(beforeSend){
    try{if(!await beforeSend())return {status:"failed",reason:"Delivery paused or original employee/project changed. Nothing sent."};}
    catch{return {status:"failed",reason:"Could not revalidate delivery authorization. Nothing sent."};}
  }
  try {
    const response = await fetch(`${base}/employee/send-verified`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-land-view-bot-token": token },
      body: JSON.stringify({ employeeId, expectedPhone, groupInviteCode, message, media,
        idempotencyKey: `site-visit:${text(payload.visitId, 120)}:${employeeId}` }),
      cache: "no-store", signal: AbortSignal.timeout(payload.recovery ? 70_000 : 180_000),
    });
    const json = await response.json().catch(() => null) as any;
    if (response.ok && json?.ok && json?.messageId && Number(json.mediaCount) === media.length) {
      return { status: "sent", messageId: text(json.messageId, 240), mediaCount: media.length };
    }
    const reason = text(json?.error || `Employee WhatsApp service returned HTTP ${response.status}.`, 500);
    if (json?.deliveryUncertain === false && [409,423].includes(response.status)) return { status: "failed", reason: reason===groupWait ? "Provider declined the message." : reason };
    return { status: "review", reason: "Delivery outcome uncertain; verify WhatsApp before any resend. " + reason };
  } catch (error: any) {
    return { status: "review", reason: "Delivery outcome uncertain; verify WhatsApp before any resend. " + text(error?.message, 500) };
  }
}

export async function attemptQueuedGroupDelivery(payload: SiteVisitWhatsAppPayload, trustedIdentity?: {active:boolean;phone:string},beforeSend?:()=>Promise<boolean>): Promise<SiteVisitWhatsAppResult> {
  const token = String(process.env.WHATSAPP_BOT_API_TOKEN || "").trim();
  const groupInviteCode = String(process.env.WHATSAPP_SITE_VISIT_GROUP_INVITE_CODE || "").trim();
  if (!token || !groupInviteCode) return { status: "failed", reason: "WhatsApp delivery configuration is incomplete." };
  const assignedEmployeeId = text(payload.employeeId, 120).toUpperCase();
  const requestedSenderId = text(payload.senderEmployeeId || payload.employeeId, 120).toUpperCase();
  if (!assignedEmployeeId || !requestedSenderId) return { status: "failed", reason: "Site Visit WhatsApp sender identity is missing." };
  if (assignedEmployeeId !== requestedSenderId) return { status: "failed", reason: "Site Visit sender identity mismatch." };
  // Fail closed. Never publish an employee Site Visit via the central Admin Bot.
  const result = await sendFromEmployeeWhatsApp(token, groupInviteCode, payload, trustedIdentity, beforeSend);
  return result;
}

export async function publishSiteVisitToWhatsApp(payload: SiteVisitWhatsAppPayload, options: { groupOnly?: boolean; retryClient?: boolean } = {}): Promise<SiteVisitWhatsAppResult> {
  const visitId = text(payload.visitId, 120);
  const assignedEmployeeId = text(payload.employeeId, 120).toUpperCase();
  const requestedSenderId = text(payload.senderEmployeeId || payload.employeeId, 120).toUpperCase();
  if (!assignedEmployeeId || !requestedSenderId || assignedEmployeeId !== requestedSenderId) return { status: "failed", reason: "Original Site Visit employee identity is required." };
  let result: SiteVisitWhatsAppResult;
  try {
    const [row] = await selectRows("site_visits", { filters: { visit_code: visitId }, limit: 1 });
    if (!row) return { status: "failed", reason: "Saved Site Visit was not found." };
    if (row.whatsapp_sent_at || row.whatsapp_message_id || row.whatsapp_publish_status === "sent") result = { status: "sent", messageId: row.whatsapp_message_id };
    else if (["sending","review"].includes(row.whatsapp_publish_status)) return { status: "review", reason: "Delivery is in progress or its outcome is uncertain. Do not resend." };
    else if (row.whatsapp_publish_status === "queued" && row.whatsapp_queue_requested_at) result = { status: "queued", reason: "Waiting for verified employee WhatsApp delivery." };
    else {
      const now = new Date().toISOString();
      const rows = await updateRows("site_visits", { visit_code: visitId, updated_at: row.updated_at ?? null, whatsapp_publish_status: row.whatsapp_publish_status ?? null }, {
        whatsapp_publish_status: "queued", whatsapp_publish_reason: "Waiting for verified employee WhatsApp delivery.",
        whatsapp_queue_requested_at: now, whatsapp_next_attempt_at: now, whatsapp_lease_token: null, whatsapp_lease_expires_at: null, updated_at: now,
      });
      if (!rows.length) return { status: "failed", reason: "Visit changed during queue registration. Refresh before retrying." };
      result = { status: "queued", reason: "Waiting for verified employee WhatsApp delivery." };
    }
    // Group work is already durably queued. Wake it without changing the sender,
    // delivery preflight, retry schedule or the missed-wake fallback.
    const botToken = String(process.env.WHATSAPP_BOT_API_TOKEN || "").trim();
    const groupWake = result.status === "queued" && botToken &&
      process.env.WHATSAPP_EMPLOYEE_QUEUE_WAKE_ENABLED === "true"
      ? wakeBot(botToken, "/employee/wake") : Promise.resolve();
    let client: ClientSiteVisitResult | undefined;
    if (!options.groupOnly) client = await queueClientSiteVisitUpdate(payload, { retryFailed: options.retryClient });
    await groupWake;
    if (client) await updateRows("site_visits", { visit_code: visitId }, { whatsapp_client_queue_error: client.status === "failed" ? client.reason || "Client queue failed." : null }).catch(()=>null);
    return { ...result, client };
  } catch (error: any) {
    return { status: "failed", reason: text(error?.message || "Site Visit queue registration failed.", 500) };
  }
}
