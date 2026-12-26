// A retry is safe only because the detailed collector deduplicates each page UUID
// and engagement flag. The browser must check consent and public path before every
// attempt; nothing is persisted across pages or sent after consent is withdrawn.
export async function deliverVisitorEvent(
  send: () => Promise<{ ok: boolean; status: number }>,
  permitted: () => boolean,
  pause: (ms: number) => Promise<void>,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!permitted()) return false;
    try {
      const response = await send();
      if (response.ok) return true;
      // Never retry malformed, forbidden, throttled, or unsupported requests.
      if (![408, 500, 502, 503, 504].includes(response.status)) return false;
    } catch {
      // A network error or lost response is safe to retry with the same UUID.
    }
    if (attempt < 2) await pause(attempt === 0 ? 800 : 2200);
  }
  return false;
}
