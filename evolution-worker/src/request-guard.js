/**
 * Strict, streaming request-body guard for the Evolution API.
 * Never buffers an unbounded request before checking its size.
 */
export async function readBoundedJsonBody(request, maxBytes = 12 * 1024) {
  const mediaType = (request.headers.get("content-type") || "")
    .split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return { ok: false, status: 415, error: "unsupported_media_type" };
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    if (!/^\\d+$/.test(declaredLength)) {
      return { ok: false, status: 400, error: "invalid_content_length" };
    }
    if (Number(declaredLength) > maxBytes) {
      return { ok: false, status: 413, error: "body_too_large" };
    }
  }

  if (!request.body) return { ok: true, raw: "" };

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 413, error: "body_too_large" };
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    return { ok: false, status: 400, error: "invalid_body" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return {
      ok: true,
      raw: new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    };
  } catch {
    return { ok: false, status: 400, error: "invalid_encoding" };
  }
}
