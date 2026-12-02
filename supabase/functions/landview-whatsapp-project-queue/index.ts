function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

function secretKey() {
  const modern = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (modern) {
    try { const keys = JSON.parse(modern); if (keys?.default) return String(keys.default); } catch {}
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Supabase server key is unavailable.");
}

async function db(path: string, init: RequestInit = {}) {
  const base = Deno.env.get("SUPABASE_URL")!;
  const key = secretKey();
  const headers = new Headers(init.headers || {});
  headers.set("apikey", key);
  headers.set("content-type", "application/json");
  if (key.split(".").length === 3) headers.set("authorization", `Bearer ${key}`);
  const response = await fetch(`${base}/rest/v1/${path}`, { ...init, headers });
  const raw = await response.text();
  if (!response.ok) throw new Error(`Database ${response.status}: ${raw.slice(0, 500)}`);
  return raw ? JSON.parse(raw) : null;
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function authenticate(req: Request) {
  const token = String(req.headers.get("x-land-view-bot-token") || "").trim();
  if (!token || token.length > 512) throw new Error("UNAUTHORIZED");
  const hash = await sha256(token);
  const rows = await db(`whatsapp_bot_tokens?select=token_hash&token_hash=eq.${encodeURIComponent(hash)}&enabled=eq.true&limit=1`, { method: "GET" }) as any[];
  if (!Array.isArray(rows) || !rows.length) throw new Error("UNAUTHORIZED");
}

function clean(value: unknown, max = 5000) { return String(value ?? "").trim().slice(0, max); }
function canonicalPhone(value: unknown) {
  const raw = clean(value, 100);
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (/^01\d{9}$/.test(digits)) digits = `88${digits}`;
  else if (/^1\d{9}$/.test(digits)) digits = `880${digits}`;
  else if (digits.startsWith("00")) digits = digits.slice(2);
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : "";
}
function normalizeProjectCode(value: unknown) {
  const raw = clean(value, 100).toUpperCase();
  const digits = raw.replace(/\D/g, "");
  return digits ? `LV-${String(Number(digits)).padStart(3, "0")}` : raw;
}
function isUuid(value: string) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }

function normalizeMedia(value: unknown) {
  if (!Array.isArray(value)) return [];
  const allowedMime = new Set(["image/jpeg", "image/png", "image/webp"]);
  let totalBase64Chars = 0;
  const result: Array<{ mimeType: string; base64: string; caption: string }> = [];
  for (const raw of value.slice(0, 8)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const base64 = clean(item.base64, 8_000_000).replace(/^data:[^;]+;base64,/i, "");
    if (!base64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(base64)) continue;
    const mimeType = clean(item.mimeType || "image/jpeg", 80).toLowerCase();
    if (!allowedMime.has(mimeType)) continue;
    totalBase64Chars += base64.length;
    if (totalBase64Chars > 12_000_000) throw new Error("Queued WhatsApp media is too large.");
    result.push({
      mimeType,
      base64,
      caption: clean(item.caption, 700),
    });
  }
  return result;
}

async function enqueueDirect(input: Record<string, unknown>) {
  const phone = canonicalPhone(input.phoneNumber);
  const message = clean(input.message, 4000);
  const media = normalizeMedia(input.media);
  const dedupeKey = clean(input.dedupeKey, 240) || null;
  const source = clean(input.source, 80) || "direct-notification";
  const eventKey = clean(input.eventKey, 100) || null;
  const priorityRaw = clean(input.priority, 20).toLowerCase();
  const priority = ["critical", "important", "routine"].includes(priorityRaw) ? priorityRaw : "routine";
  const recipientGroup = clean(input.recipientGroup, 100) || null;
  const templateKey = clean(input.templateKey, 100) || null;
  if (!phone) throw new Error("A valid employee WhatsApp number is required.");
  if (!message) throw new Error("Message is required.");
  const jid = `${phone}@s.whatsapp.net`;
  const row = {
    conversation_id: null,
    to_jid: jid,
    message,
    media_json: media.length ? media : null,
    dedupe_key: dedupeKey,
    source,
    event_key: eventKey,
    priority,
    recipient_group: recipientGroup,
    template_key: templateKey,
  };
  if (dedupeKey) {
    await db("whatsapp_client_outbox?on_conflict=dedupe_key", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify([row]),
    });
    const rows = await db(`whatsapp_client_outbox?select=id,status,attempt_count,provider_message_id,last_error,created_at,sent_at&dedupe_key=eq.${encodeURIComponent(dedupeKey)}&limit=1`, { method: "GET" }) as any[];
    return rows?.[0] || { status: "pending" };
  }
  const rows = await db("whatsapp_client_outbox", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify([row]),
  }) as any[];
  return rows?.[0] || null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed." }, 405);
  try {
    await authenticate(req);
    const input = await req.json() as Record<string, unknown>;
    const action = clean(input.action, 80);

    if (action === "directQueue") {
      return json({ success: true, data: await enqueueDirect(input) });
    }

    if (action !== "projectQueue") throw new Error("Unsupported action.");

    const projectId = clean(input.projectId, 100);
    const projectCode = normalizeProjectCode(input.projectCode || projectId);
    const message = clean(input.message, 4000);
    const media = normalizeMedia(input.media);
    const dedupeKey = clean(input.dedupeKey, 240) || null;
    const source = clean(input.source, 80) || "project-update";
    if ((!projectId && !projectCode) || !message) throw new Error("Project and message are required.");

    const filter = isUuid(projectId) ? `id=eq.${encodeURIComponent(projectId)}` : `project_code=eq.${encodeURIComponent(projectCode)}`;
    const projects = await db(`projects?select=id,project_code,client_id,phone_number_snapshot,client_name_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone,whatsapp_number_checked_at&${filter}&limit=1`, { method: "GET" }) as any[];
    const project = projects?.[0];
    if (!project) throw new Error("Project not found.");

    let client = null as any;
    if (project.client_id) {
      const clients = await db(`clients?select=id,name,phone_number&id=eq.${encodeURIComponent(project.client_id)}&limit=1`, { method: "GET" }) as any[];
      client = clients?.[0] || null;
    }
    const phone = canonicalPhone(project.phone_number_snapshot);
    if (!phone || project.whatsapp_updates_enabled !== true || project.whatsapp_number_status !== 'active' || !project.whatsapp_number_checked_at || canonicalPhone(project.whatsapp_checked_phone)!==phone) throw new Error('Project WhatsApp recipient is not enabled and verified against its registered number.');
    const jid = `${phone}@s.whatsapp.net`;
    const now = new Date().toISOString();

    const conversations = await db("whatsapp_client_conversations?on_conflict=wa_jid", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify([{ wa_jid: jid, phone_number: phone, client_id: client?.id || project.client_id || null, project_id: project.id, client_name: client?.name || project.client_name_snapshot || null, project_code: project.project_code, verified_at: now, updated_at: now }]),
    }) as any[];
    const conversation = conversations?.[0];
    if (!conversation?.id) throw new Error("Could not create WhatsApp conversation.");

    const row = { conversation_id: conversation.id, notification_project_id: project.id, to_jid: jid, message, media_json: media.length ? media : null, dedupe_key: dedupeKey, source };
    if (dedupeKey) {
      await db("whatsapp_client_outbox?on_conflict=dedupe_key", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify([row]),
      });
      const rows = await db(`whatsapp_client_outbox?select=id,status,attempt_count,created_at&dedupe_key=eq.${encodeURIComponent(dedupeKey)}&limit=1`, { method: "GET" }) as any[];
      return json({ success: true, data: rows?.[0] || { status: "pending" } });
    }

    const rows = await db("whatsapp_client_outbox", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify([row]),
    }) as any[];
    return json({ success: true, data: rows?.[0] || null });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "UNAUTHORIZED") return json({ success: false, error: "Unauthorized." }, 401);
    return json({ success: false, error: message }, 500);
  }
});