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

// Share only currently running token lookups within this isolate. Never cache
// authorization decisions after completion: sequential requests recheck revocation.
const tokenChecks = new Map<string, Promise<boolean>>();
async function verifyTokenHash(hash: string): Promise<boolean> {
  const existing = tokenChecks.get(hash);
  if (existing) return existing;
  const pending = (async () => {
    const rows = await db(`whatsapp_bot_tokens?select=enabled&token_hash=eq.${encodeURIComponent(hash)}&enabled=eq.true&limit=1`, { method: "GET", signal: AbortSignal.timeout(15000) });
    return Array.isArray(rows) && rows.length === 1 && rows[0]?.enabled === true;
  })();
  // Bound the number of concurrent distinct hashes kept in memory; never skip verification.
  if (tokenChecks.size >= 64) return pending;
  tokenChecks.set(hash, pending);
  try { return await pending; }
  finally { if (tokenChecks.get(hash) === pending) tokenChecks.delete(hash); }
}

async function authenticate(req: Request) {
  const token = String(req.headers.get("x-land-view-bot-token") || "").trim();
  if (!token || token.length > 512) throw new Error("UNAUTHORIZED");
  const hash = await sha256(token);
  if (!(await verifyTokenHash(hash))) throw new Error("UNAUTHORIZED");
}

function clean(value: unknown, max = 5000) {
  return String(value ?? "").trim().slice(0, max);
}

function keyPart(value: unknown, max = 500) {
  const result = clean(value, max);
  if (!result || /[\u0000-\u001f]/.test(result)) throw new Error("Invalid key value.");
  return result;
}

async function handle(action: string, input: Record<string, unknown>) {
  if (action === "health") return { ok: true, backend: "supabase", service: "landview-whatsapp-finance-outbox" };

  if (action === "recover") return await db("rpc/landview_whatsapp_group_delivery",{method:"POST",body:JSON.stringify({p_queue:"finance",p_action:"recover",p_input:{}})});

  if (action === "next") {
    const now = new Date().toISOString();
    const rows = await db(`whatsapp_finance_outbox?select=id,dedupe_key,message,group_invite_code,status,attempt_count&status=eq.pending&next_attempt_at=lte.${encodeURIComponent(now)}&order=created_at.asc&limit=1`, { method: "GET" }) as any[];
    const row = rows?.[0];
    if (!row) return null;
    const claimed = await db(`whatsapp_finance_outbox?id=eq.${encodeURIComponent(row.id)}&status=eq.pending`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "sending", attempt_count: Number(row.attempt_count || 0) + 1, updated_at: now }),
    }) as any[];
    return claimed?.[0] || null;
  }

  if (["preflight","sent","retry","review","suppress"].includes(action)) {
    const result=await db("rpc/landview_whatsapp_group_delivery",{method:"POST",body:JSON.stringify({p_queue:"finance",p_action:action,p_input:input})}) as any;
    if(action!=="preflight"&&!result?.ok)throw Error("Finance claim changed or acknowledgement invalid.");
    return result;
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