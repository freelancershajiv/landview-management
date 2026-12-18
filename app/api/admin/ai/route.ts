import { createHmac, randomUUID } from "node:crypto";
import { requirePortalSession } from "@/lib/server-auth";

export const maxDuration = 60;
const gateway = "https://ai-bridge.landview.com.bd/ask";
function reply(status: number, answer: string) {
  return Response.json({answer}, {status, headers: {"Cache-Control":"private, no-store"}});
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== "https://app.landview.com.bd" ||
      request.headers.get("content-type") !== "application/json") return reply(403,"Invalid origin or type.");
  await requirePortalSession(["admin"]);
  const key = request.headers.get("x-landview-pair") || "";
  if (!/^[a-f0-9]{64}$/.test(key)) return reply(400,"Enter the pairing key from your PC.");
  const length = Number(request.headers.get("content-length"));
  if (length > 32000) return reply(413,"Shorten your request.");
  const raw = await request.text();
  if (raw.length > 32000) return reply(413,"Shorten your request.");
  let question: unknown;
  try { question = JSON.parse(raw)?.question; } catch { return reply(400,"Invalid input."); }
  if (typeof question !== "string" || !question.trim() || Buffer.byteLength(question)>7000)
    return reply(400,"Use a question up to 7,000 UTF-8 bytes.");
  try {
    const body = JSON.stringify({question, time:Date.now(), nonce:randomUUID()});
    const signature = createHmac("sha256",key).update(body).digest("hex");
    const res = await fetch(gateway, {
      method:"POST", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(53000),
      headers:{"Content-Type":"application/json", "X-LV-Signature":signature},
      body
    });
    if (res.status === 401) return reply(401,"Pairing failed. Check the current PC key.");
    if (res.status === 429) return reply(429,"PC busy. Try again after the current task.");
    if (res.ok && res.headers.get("content-type")?.startsWith("application/json")) {
      const response = await res.text();
      if (createHmac("sha256", key).update(signature + response).digest("hex") !== res.headers.get("x-lv-proof"))
        return reply(502,"Could not verify the office PC.");
      const result = JSON.parse(response);
      if (typeof result.answer === "string" && result.answer.length <= 32000)
        return reply(200,result.answer);
    }
  } catch { /* Keep infrastructure details out of browser responses. */ }
  return reply(503,"No model response. Check your office bridge, tunnel and Ollama, or try a shorter task.");
}
