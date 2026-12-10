/** Largest POST body accepted. Real ones are a few hundred bytes. */
export const MAX_BODY_BYTES = 8 * 1024;

export type BodyResult = { ok: true; body: unknown } | { ok: false; status: 413 | 415; reason: string };

/**
 * Reads a POST body as JSON, refusing anything that isn't JSON (415) or is over MAX_BODY_BYTES (413).
 * Requiring the JSON content type also means a plain HTML form on another site can't post here, since a
 * form can't set it without a CORS preflight. Invalid JSON gives a null body; each route then says what's wrong.
 */
export async function readJsonBody(request: Request): Promise<BodyResult> {
  const contentType = (request.headers.get("Content-Type") ?? "").toLowerCase();
  if (!contentType.startsWith("application/json")) return { ok: false, status: 415, reason: "Send JSON." };
  const tooLarge = { ok: false, status: 413, reason: "That request is too large." } as const;
  // Check the declared size first, then the real one, since Content-Length can be missing or wrong
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) return tooLarge;
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) return tooLarge;
  try {
    return { ok: true, body: JSON.parse(new TextDecoder().decode(raw)) };
  } catch {
    return { ok: true, body: null };
  }
}
