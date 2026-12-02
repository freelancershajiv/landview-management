function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function secretKey() {
  const modern = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (modern) {
    try {
      const keys = JSON.parse(modern);
      if (keys?.default) return String(keys.default);
    } catch {}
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

function clean(value: unknown, max = 5000) {
  return String(value ?? "").trim().slice(0, max);
}
function keyPart(value: unknown, max = 500) {
  const result = clean(value, max);
  if (!result || /[\u0000-\u001f]/.test(result)) throw new Error("Invalid key value.");
  return result;
}
function canonicalPhone(value: unknown) {
  let digits = clean(value, 100).replace(/\D/g, "");
  if (digits.startsWith("880") && digits.length >= 13) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith("88") && digits.length >= 13) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("1")) digits = `0${digits}`;
  return digits;
}
function phoneToJid(value: unknown) {
  const local = canonicalPhone(value);
  if (!/^01\d{9}$/.test(local)) return "";
  return `88${local}@s.whatsapp.net`;
}
function projectCodeKey(value: unknown) {
  const raw = clean(value, 100).toUpperCase();
  const match = raw.match(/(?:^|\b)LV\s*[- ]?\s*0*(\d{1,6})(?:\b|$)/i) || raw.match(/^0*(\d{1,6})$/);
  return match ? String(Number(match[1])) : "";
}
function safeDate(value: unknown) {
  const d = new Date(clean(value, 100) || Date.now());
  return Number.isFinite(d.getTime()) ? d.toISOString() : new Date().toISOString();
}
function minimalProject(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    projectCode: row.project_code || "",
    projectName: row.project_name || "",
    projectType: row.project_type || "",
    location: row.location || "",
    designStage: row.design_stage_status || "",
    approvalStage: row.approval_stage_status || "",
    supervisionStage: row.supervision_stage_status || "",
  };
}

async function getAllClients() {
  return await db("clients?select=id,client_code,name,phone_number,status&limit=5000", { method: "GET" }) as any[];
}
async function getAllProjects() {
  return await db("projects?select=id,project_code,client_id,project_name,project_type,location,phone_number_snapshot,client_name_snapshot,design_stage_status,approval_stage_status,supervision_stage_status&limit=5000", { method: "GET" }) as any[];
}
async function clientAndProjectsForPhone(phone: string) {
  if (!/^01\d{9}$/.test(phone)) return { matchedClient: null, projects: [] };
  const clients = await getAllClients();
  const matchedClient = clients.find((c) => canonicalPhone(c.phone_number) === phone) || null;
  const projects = await getAllProjects();
  const matches = projects.filter((p) => {
    const snapshot = canonicalPhone(p.phone_number_snapshot);
    if (/^01\d{9}$/.test(snapshot)) return snapshot === phone;
    return Boolean(matchedClient && String(p.client_id || "") === String(matchedClient.id));
  });
  return { matchedClient, projects: matches };
}
async function projectForConversation(conversation: any) {
  if (!conversation?.project_id) return null;
  const rows = await db(`projects?select=id,project_code,client_id,project_name,project_type,location,phone_number_snapshot,client_name_snapshot,design_stage_status,approval_stage_status,supervision_stage_status&id=eq.${encodeURIComponent(conversation.project_id)}&limit=1`, { method: "GET" }) as any[];
  return rows?.[0] || null;
}
async function latestVisit(projectId: string) {
  const rows = await db(`site_visits?select=visit_code,visit_date,visit_purpose,purpose,observations,action_required,status,visited_by,created_at&project_id=eq.${encodeURIComponent(projectId)}&order=visit_date.desc,created_at.desc&limit=1`, { method: "GET" }) as any[];
  return rows?.[0] || null;
}

async function handle(action: string, input: Record<string, unknown>) {
  if (action === "health") return { ok: true, backend: "supabase", service: "landview-whatsapp-bot-store" };

  if (action === "enqueue") {
    const dedupeKey = keyPart(input.dedupeKey, 240);
    const message = clean(input.message, 4000);
    const groupInviteCode = clean(input.groupInviteCode, 200);
    if (!message || !groupInviteCode) throw new Error("Message and group invite code are required.");
    await db("whatsapp_site_visit_outbox?on_conflict=dedupe_key", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify([{ dedupe_key: dedupeKey, message, group_invite_code: groupInviteCode }]),
    });
    const rows = await db(`whatsapp_site_visit_outbox?select=id,status,attempt_count,created_at&dedupe_key=eq.${encodeURIComponent(dedupeKey)}&limit=1`, { method: "GET" }) as any[];
    return rows?.[0] || { status: "pending" };
  }

  if (action === "authGet") {
    const sessionId = keyPart(input.sessionId, 160);
    const keyId = keyPart(input.keyId, 500);
    const rows = await db(`whatsapp_bot_auth?select=value&session_id=eq.${encodeURIComponent(sessionId)}&key_id=eq.${encodeURIComponent(keyId)}&limit=1`, { method: "GET" }) as any[];
    return { value: rows?.[0]?.value ?? null };
  }
  if (action === "authSet") {
    const sessionId = keyPart(input.sessionId, 160);
    const keyId = keyPart(input.keyId, 500);
    if (input.value === undefined) throw new Error("Auth value is required.");
    await db("whatsapp_bot_auth?on_conflict=session_id,key_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ session_id: sessionId, key_id: keyId, value: input.value, updated_at: new Date().toISOString() }]),
    });
    return { ok: true };
  }
  if (action === "authSetMany") {
    const sessionId = keyPart(input.sessionId, 160);
    const items = Array.isArray(input.items) ? input.items as any[] : [];
    if (items.length > 2500) throw new Error("Too many auth items in one request.");
    if (!items.length) return { ok: true, count: 0 };
    const now = new Date().toISOString();
    const rows = items.map((item) => {
      const keyId = keyPart(item?.keyId, 500);
      if (item?.value === undefined) throw new Error("Auth value is required.");
      return { session_id: sessionId, key_id: keyId, value: item.value, updated_at: now };
    });
    for (let i = 0; i < rows.length; i += 250) {
      await db("whatsapp_bot_auth?on_conflict=session_id,key_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(rows.slice(i, i + 250)),
      });
    }
    return { ok: true, count: rows.length };
  }
  if (action === "authDelete") {
    const sessionId = keyPart(input.sessionId, 160);
    const keyId = keyPart(input.keyId, 500);
    await db(`whatsapp_bot_auth?session_id=eq.${encodeURIComponent(sessionId)}&key_id=eq.${encodeURIComponent(keyId)}`, { method: "DELETE" });
    return { ok: true };
  }
  if (action === "authReset") {
    const sessionId = keyPart(input.sessionId, 160);
    await db(`whatsapp_bot_auth?session_id=eq.${encodeURIComponent(sessionId)}`, { method: "DELETE" });
    return { ok: true };
  }

  if (action === "outboxRecoverStale") {
    const stale = new Date(Date.now() - 10 * 60_000).toISOString();
    await db(`whatsapp_site_visit_outbox?status=eq.sending&updated_at=lt.${encodeURIComponent(stale)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status: "pending", updated_at: new Date().toISOString(), last_error: "Recovered after interrupted sender process." }),
    });
    await db(`whatsapp_client_outbox?status=eq.sending&updated_at=lt.${encodeURIComponent(stale)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status: "pending", updated_at: new Date().toISOString(), last_error: "Recovered after interrupted sender process." }),
    }).catch(() => null);
    return { ok: true };
  }
  if (action === "outboxNext") {
    const now = new Date().toISOString();
    const rows = await db(`whatsapp_site_visit_outbox?select=id,dedupe_key,message,group_invite_code,status,attempt_count&status=eq.pending&next_attempt_at=lte.${encodeURIComponent(now)}&order=created_at.asc&limit=1`, { method: "GET" }) as any[];
    const row = rows?.[0];
    if (!row) return null;
    const claimed = await db(`whatsapp_site_visit_outbox?id=eq.${encodeURIComponent(row.id)}&status=eq.pending`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "sending", attempt_count: Number(row.attempt_count || 0) + 1, updated_at: now }),
    }) as any[];
    return claimed?.[0] || null;
  }
  if (action === "outboxSent") {
    const id = keyPart(input.id, 100);
    await db(`whatsapp_site_visit_outbox?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status: "sent", provider_message_id: clean(input.messageId, 500) || null, last_error: null, sent_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
    });
    return { ok: true };
  }
  if (action === "outboxRetry") {
    const id = keyPart(input.id, 100);
    const attempts = Math.max(1, Math.trunc(Number(input.attemptCount || 1)));
    const terminal = attempts >= 10;
    const delayMs = Math.min(15 * 60_000, 15_000 * Math.pow(2, Math.min(6, attempts - 1)));
    await db(`whatsapp_site_visit_outbox?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status: terminal ? "failed" : "pending", last_error: clean(input.error, 1000) || "WhatsApp send failed.", next_attempt_at: new Date(Date.now() + delayMs).toISOString(), updated_at: new Date().toISOString() }),
    });
    return { ok: true, terminal };
  }

  if (action === "clientInbound") {
    const jid = keyPart(input.jid, 200);
    const phone = canonicalPhone(input.phoneNumber || jid.split("@")[0]);
    const messageId = clean(input.messageId, 500);
    const body = clean(input.body, 4000);
    const messageType = clean(input.messageType, 40) || "text";
    const sentAt = safeDate(input.sentAt);

    if (messageId) {
      const existingMessage = await db(`whatsapp_client_messages?select=id,conversation_id&wa_message_id=eq.${encodeURIComponent(messageId)}&limit=1`, { method: "GET" }) as any[];
      if (existingMessage?.length) return { duplicate: true, conversationId: existingMessage[0].conversation_id };
    }

    const existingRows = await db(`whatsapp_client_conversations?select=*&wa_jid=eq.${encodeURIComponent(jid)}&limit=1`, { method: "GET" }) as any[];
    const existing = existingRows?.[0] || null;
    const matched = await clientAndProjectsForPhone(phone);
    let client = matched.matchedClient;
    let allowedProjects = matched.projects;
    let selectedProject = null as any;

    if (existing?.project_id) {
      selectedProject = await projectForConversation(existing);
      if (selectedProject && !allowedProjects.some((p) => String(p.id) === String(selectedProject.id))) selectedProject = null;
    }

    const requestedKey = projectCodeKey(body);
    if (requestedKey && /(?:^|\b)LV\s*[- ]?\s*\d/i.test(body)) {
      selectedProject = allowedProjects.find((p) => projectCodeKey(p.project_code) === requestedKey) || null;
    } else if (!selectedProject && requestedKey) {
      selectedProject = allowedProjects.find((p) => projectCodeKey(p.project_code) === requestedKey) || null;
    }
    if (!selectedProject && !/(?:^|\b)LV\s*[- ]?\s*\d/i.test(body) && allowedProjects.length === 1) selectedProject = allowedProjects[0];

    if (!client && selectedProject?.client_id) {
      const clients = await getAllClients();
      client = clients.find((c) => String(c.id) === String(selectedProject.client_id)) || null;
    }

    const now = new Date().toISOString();
    const verified = Boolean(client || selectedProject || allowedProjects.length);
    const row = {
      wa_jid: jid,
      phone_number: phone || null,
      client_id: client?.id || selectedProject?.client_id || null,
      project_id: selectedProject?.id || null,
      client_name: client?.name || selectedProject?.client_name_snapshot || null,
      project_code: selectedProject?.project_code || null,
      status: existing?.status || "open",
      human_handoff: Boolean(existing?.human_handoff),
      verified_at: verified ? (existing?.verified_at || now) : null,
      unread_count: Number(existing?.unread_count || 0) + 1,
      last_message_at: sentAt,
      last_inbound_at: sentAt,
      updated_at: now,
    };
    const conversations = await db("whatsapp_client_conversations?on_conflict=wa_jid", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify([row]),
    }) as any[];
    const conversation = conversations?.[0];
    if (!conversation?.id) throw new Error("Could not save client WhatsApp conversation.");

    await db("whatsapp_client_messages", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify([{ conversation_id: conversation.id, wa_message_id: messageId || null, direction: "inbound", message_type: messageType, body: body || null, sender_jid: jid, sent_at: sentAt, metadata: {} }]),
    });

    const project = selectedProject;
    const visit = project?.id ? await latestVisit(project.id) : null;
    return {
      duplicate: false,
      verified,
      conversation: {
        id: conversation.id,
        humanHandoff: Boolean(conversation.human_handoff),
        clientName: conversation.client_name || "",
        projectCode: conversation.project_code || "",
      },
      client: client ? { id: client.id, name: client.name || "" } : null,
      project: minimalProject(project),
      projects: allowedProjects.slice(0, 20).map(minimalProject),
      latestVisit: visit,
    };
  }

  if (action === "clientContext") {
    const conversationId = keyPart(input.conversationId, 100);
    const rows = await db(`whatsapp_client_conversations?select=*&id=eq.${encodeURIComponent(conversationId)}&limit=1`, { method: "GET" }) as any[];
    const conversation = rows?.[0];
    if (!conversation) throw new Error("Conversation not found.");
    const matched = await clientAndProjectsForPhone(canonicalPhone(conversation.phone_number));
    const project = matched.projects.find((p) => String(p.id) === String(conversation.project_id)) || null;
    const visit = project?.id ? await latestVisit(project.id) : null;
    return { conversation, project: minimalProject(project), latestVisit: visit };
  }

  if (action === "clientHandoff") {
    const conversationId = keyPart(input.conversationId, 100);
    const enabled = input.enabled !== false;
    const rows = await db(`whatsapp_client_conversations?id=eq.${encodeURIComponent(conversationId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ human_handoff: enabled, updated_at: new Date().toISOString() }),
    }) as any[];
    return rows?.[0] || null;
  }

  if (action === "clientList") {
    const limit = Math.max(1, Math.min(200, Math.trunc(Number(input.limit || 100))));
    return await db(`whatsapp_client_conversations?select=id,wa_jid,phone_number,client_id,project_id,client_name,project_code,status,human_handoff,verified_at,unread_count,last_message_at,last_inbound_at,last_outbound_at,created_at,updated_at&order=last_message_at.desc.nullslast&limit=${limit}`, { method: "GET" });
  }

  if (action === "clientMessages") {
    const conversationId = keyPart(input.conversationId, 100);
    const limit = Math.max(1, Math.min(300, Math.trunc(Number(input.limit || 100))));
    const rows = await db(`whatsapp_client_messages?select=id,conversation_id,wa_message_id,direction,message_type,body,media_url,sender_jid,delivery_status,sent_at,created_at&conversation_id=eq.${encodeURIComponent(conversationId)}&order=sent_at.desc,created_at.desc&limit=${limit}`, { method: "GET" }) as any[];
    return rows.reverse();
  }

  if (action === "clientMarkRead") {
    const conversationId = keyPart(input.conversationId, 100);
    await db(`whatsapp_client_conversations?id=eq.${encodeURIComponent(conversationId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ unread_count: 0, updated_at: new Date().toISOString() }),
    });
    return { ok: true };
  }

  if (action === "clientQueue") {
    const conversationId = keyPart(input.conversationId, 100);
    const message = clean(input.message, 4000);
    if (!message) throw new Error("Message is required.");
    const convRows = await db(`whatsapp_client_conversations?select=id,wa_jid&id=eq.${encodeURIComponent(conversationId)}&limit=1`, { method: "GET" }) as any[];
    const conv = convRows?.[0];
    if (!conv?.wa_jid) throw new Error("Conversation not found.");
    const dedupeKey = clean(input.dedupeKey, 240) || null;
    const rows = await db(dedupeKey ? "whatsapp_client_outbox?on_conflict=dedupe_key" : "whatsapp_client_outbox", {
      method: "POST",
      headers: { Prefer: dedupeKey ? "resolution=ignore-duplicates,return=representation" : "return=representation" },
      body: JSON.stringify([{ conversation_id: conversationId, to_jid: conv.wa_jid, message, dedupe_key: dedupeKey, source: clean(input.source, 80) || "admin" }]),
    }) as any[];
    return rows?.[0] || null;
  }

  if (action === "clientProjectQueue") {
    const projectKey = projectCodeKey(input.projectCode);
    const projectId = clean(input.projectId, 100);
    const message = clean(input.message, 4000);
    if (!message || (!projectKey && !projectId)) throw new Error("Project and message are required.");
    const projects = await getAllProjects();
    const project = projects.find((p) => projectId ? String(p.id) === projectId : projectCodeKey(p.project_code) === projectKey);
    if (!project) throw new Error("Project not found.");
    let phone = canonicalPhone(project.phone_number_snapshot);
    let client = null as any;
    if (project.client_id) {
      const clients = await getAllClients();
      client = clients.find((c) => String(c.id) === String(project.client_id)) || null;
      if (!phone) phone = canonicalPhone(client?.phone_number);
    }
    const jid = phoneToJid(phone);
    if (!jid) throw new Error("Project does not have a valid registered WhatsApp phone number.");
    const now = new Date().toISOString();
    const convRows = await db("whatsapp_client_conversations?on_conflict=wa_jid", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify([{ wa_jid: jid, phone_number: phone, client_id: client?.id || project.client_id || null, project_id: project.id, client_name: client?.name || project.client_name_snapshot || null, project_code: project.project_code, verified_at: now, updated_at: now }]),
    }) as any[];
    const conv = convRows?.[0];
    const dedupeKey = clean(input.dedupeKey, 240) || null;
    if (dedupeKey) {
      await db("whatsapp_client_outbox?on_conflict=dedupe_key", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify([{ conversation_id: conv.id, to_jid: jid, message, dedupe_key: dedupeKey, source: clean(input.source, 80) || "project-update" }]),
      });
      const rows = await db(`whatsapp_client_outbox?select=*&dedupe_key=eq.${encodeURIComponent(dedupeKey)}&limit=1`, { method: "GET" }) as any[];
      return rows?.[0] || { status: "pending" };
    }
    const rows = await db("whatsapp_client_outbox", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify([{ conversation_id: conv.id, to_jid: jid, message, source: clean(input.source, 80) || "project-update" }]) }) as any[];
    return rows?.[0] || null;
  }

  if (action === "clientOutboxNext") {
    const now = new Date().toISOString();
    const rows = await db(`whatsapp_client_outbox?select=id,conversation_id,to_jid,message,status,attempt_count,source&status=eq.pending&next_attempt_at=lte.${encodeURIComponent(now)}&order=created_at.asc&limit=1`, { method: "GET" }) as any[];
    const row = rows?.[0];
    if (!row) return null;
    const claimed = await db(`whatsapp_client_outbox?id=eq.${encodeURIComponent(row.id)}&status=eq.pending`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "sending", attempt_count: Number(row.attempt_count || 0) + 1, updated_at: now }),
    }) as any[];
    return claimed?.[0] || null;
  }

  if (action === "clientOutboxSent") {
    const id = keyPart(input.id, 100);
    const messageId = clean(input.messageId, 500) || null;
    const rows = await db(`whatsapp_client_outbox?select=*&id=eq.${encodeURIComponent(id)}&limit=1`, { method: "GET" }) as any[];
    const row = rows?.[0];
    if (!row) throw new Error("Client outbox message not found.");
    const now = new Date().toISOString();
    await db(`whatsapp_client_outbox?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "sent", provider_message_id: messageId, last_error: null, sent_at: now, updated_at: now }) });
    if (row.conversation_id) {
      await db("whatsapp_client_messages", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ conversation_id: row.conversation_id, wa_message_id: messageId, direction: "outbound", message_type: "text", body: row.message, sender_jid: "LAND_VIEW", delivery_status: "sent", sent_at: now, metadata: { source: row.source || "outbox" } }]) });
      await db(`whatsapp_client_conversations?id=eq.${encodeURIComponent(row.conversation_id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_message_at: now, last_outbound_at: now, updated_at: now }) });
    }
    return { ok: true };
  }

  if (action === "clientOutboxRetry") {
    const id = keyPart(input.id, 100);
    const attempts = Math.max(1, Math.trunc(Number(input.attemptCount || 1)));
    const terminal = attempts >= 10;
    const delayMs = Math.min(15 * 60_000, 15_000 * Math.pow(2, Math.min(6, attempts - 1)));
    await db(`whatsapp_client_outbox?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: terminal ? "failed" : "pending", last_error: clean(input.error, 1000) || "WhatsApp send failed.", next_attempt_at: new Date(Date.now() + delayMs).toISOString(), updated_at: new Date().toISOString() }) });
    return { ok: true, terminal };
  }

  throw new Error("Unsupported action.");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed." }, 405);
  try {
    await authenticate(req);
    const input = await req.json() as Record<string, unknown>;
    const data = await handle(clean(input.action, 80), input);
    return json({ success: true, data });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "UNAUTHORIZED") return json({ success: false, error: "Unauthorized." }, 401);
    return json({ success: false, error: message }, 500);
  }
});