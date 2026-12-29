// Temporary, cloud-only OCR through Cloudflare AI Search.
// Uploaded source items are deleted immediately after their extracted chunks are read.
export const MAX_CLOUD_OCR_BYTES = 5 * 1024 * 1024;
export const MAX_CLOUD_OCR_CHARS = 30000;
const OCR_INSTANCE_ID = "echo-ocr";
const POLL_INTERVAL_MS = 1000;
const MAX_POLL_ATTEMPTS = 90;
const MAX_CHUNKS = 100;

export function normalizeCloudOcrError(error) {
  const details = [
    error?.code,
    error?.name,
    error?.message,
    typeof error === "string" ? error : ""
  ].filter(Boolean).join(" ").toLowerCase();
  const quotaReached =
    /workers_ai_free_allocation_exceeded|monthly_query_quota_exceeded|quota[_ -]exceeded|free allocation exceeded|monthly allocation exceeded|payment required/.test(details) ||
    Number(error?.status) === 402;
  if (quotaReached) {
    return {
      code: "ECHO_OCR_LIMIT_REACHED",
      status: 429,
      message: "انتهى الحد الشهري المتاح لـ ECHO لمعالجة الملفات عبر OCR السحابي. ستعود الخدمة عند تجديد الحصة الشهرية."
    };
  }
  return {
    code: "ECHO_OCR_UNAVAILABLE",
    status: 503,
    message: "تعذر إكمال OCR السحابي حاليًا. لم نستخدم أي تحليل محلي أو مزود مدفوع بديل."
  };
}

function getExtension(fileName) {
  const clean = String(fileName || "").split(/[\\/]/).pop() || "";
  const index = clean.lastIndexOf(".");
  return index > 0 ? clean.slice(index + 1).toLowerCase() : "";
}

function validateOcrInput(fileName, contentType, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > MAX_CLOUD_OCR_BYTES) {
    throw new Error("حجم الملف خارج حد OCR السحابي الآمن البالغ 5 ميجابايت.");
  }
  const mime = String(contentType || "").toLowerCase().split(";")[0].trim();
  const extension = getExtension(fileName);
  const isPdf = extension === "pdf" && mime === "application/pdf";
  const imageMimes = new Set(["image/png", "image/jpeg", "image/webp"]);
  if (!isPdf && !imageMimes.has(mime)) {
    throw new Error("يدعم OCR السحابي ملفات PDF وصور PNG وJPEG وWebP فقط.");
  }
  return { mime, extension: isPdf ? "pdf" : mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg" };
}

async function getOcrInstance(env) {
  const namespace = env?.AI_SEARCH;
  if (!namespace || typeof namespace.get !== "function" || typeof namespace.create !== "function") {
    throw new Error("خدمة OCR السحابية غير مهيأة على Worker.");
  }
  const current = namespace.get(OCR_INSTANCE_ID);
  try {
    const info = await current.info();
    if (info?.indexing_options?.use_ocr !== true ||
        info?.index_method?.vector !== false ||
        info?.index_method?.keyword !== true) {
      await current.update({
        index_method: { vector: false, keyword: true },
        indexing_options: { use_ocr: true, file_summary: false }
      });
    }
    return current;
  } catch (lookupError) {
    try {
      return await namespace.create({
        id: OCR_INSTANCE_ID,
        index_method: { vector: false, keyword: true },
        indexing_options: { use_ocr: true, file_summary: false },
        chunk_size: 512,
        chunk_overlap: 0,
        max_num_results: 100
      });
    } catch (createError) {
      // Another concurrent request may have created the singleton instance.
      try {
        const created = namespace.get(OCR_INSTANCE_ID);
        await created.info();
        return created;
      } catch {
        throw createError;
      }
    }
  }
}

export async function extractCloudOcr(env, { fileName, contentType, bytes }) {
  const validated = validateOcrInput(fileName, contentType, bytes);
  const instance = await getOcrInstance(env);
  const key = "echo-ocr-" + crypto.randomUUID() + "." + validated.extension;
  let uploaded = null;

  try {
    uploaded = await instance.items.upload(
      key,
      new Blob([bytes], { type: validated.mime })
    );
    if (!uploaded?.id) throw new Error("لم تُرجع خدمة OCR معرّفًا للملف المؤقت.");

    const item = instance.items.get(uploaded.id);
    let info = null;
    for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
      info = await item.info();
      if (info?.status === "completed") break;
      if (["error", "skipped", "outdated"].includes(info?.status)) {
        const logs = await item.logs({ limit: 30 }).catch(() => null);
        const logText = JSON.stringify(logs || {});
        const normalized = normalizeCloudOcrError(logText);
        if (normalized.code === "ECHO_OCR_LIMIT_REACHED") {
          const quotaError = new Error(normalized.message);
          quotaError.code = normalized.code;
          quotaError.status = normalized.status;
          throw quotaError;
        }
        throw new Error("فشلت معالجة الملف داخل محرك OCR السحابي: " + info.status);
      }
      if (attempt + 1 < MAX_POLL_ATTEMPTS) {
        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    }
    if (info?.status !== "completed") {
      throw new Error("انتهت مهلة انتظار OCR السحابي قبل اكتمال استخراج النص.");
    }

    const output = [];
    let totalChars = 0;
    const chunkCount = Math.min(Number(info.chunks_count) || 0, MAX_CHUNKS);
    for (let offset = 0; offset < chunkCount; offset += 100) {
      const page = await item.chunks({ limit: 100, offset });
      for (const chunk of page?.result || []) {
        const value = String(chunk?.text || "");
        if (!value) continue;
        const remaining = MAX_CLOUD_OCR_CHARS - totalChars;
        if (remaining <= 0) break;
        const piece = value.slice(0, remaining);
        output.push(piece);
        totalChars += piece.length;
      }
      if (totalChars >= MAX_CLOUD_OCR_CHARS) break;
    }
    const text = output.join("\n\n").trim();
    return {
      supported: Boolean(text),
      reason: text ? null : "no_text_detected",
      text,
      truncated: totalChars >= MAX_CLOUD_OCR_CHARS || chunkCount > MAX_CHUNKS,
      characters: text.length,
      format: "cloudflare-ai-search-ocr"
    };
  } catch (error) {
    const normalized = normalizeCloudOcrError(error);
    if (normalized.code === "ECHO_OCR_LIMIT_REACHED") {
      const quotaError = new Error(normalized.message);
      quotaError.code = normalized.code;
      quotaError.status = normalized.status;
      throw quotaError;
    }
    throw error;
  } finally {
    if (uploaded?.id) {
      try { await instance.items.delete(uploaded.id); }
      catch (error) {
        console.warn("ECHO temporary OCR item cleanup failed:", String(error?.message || error).slice(0, 180));
      }
    }
  }
}
