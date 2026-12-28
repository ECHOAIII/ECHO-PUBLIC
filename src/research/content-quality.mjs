const STOP_WORDS = new Set([
  "ما","ماذا","متى","أين","كيف","هل","عن","في","من","إلى","على","مع","آخر","اخر","حدث","حصل","اليوم","أمس","امس","الآن","الان","نتيجة","نتائج","مباراة","مباريات","ضد","بين","آخر","اخبار","أخبار",
  "the","a","an","and","or","of","to","in","on","for","with","what","when","where","who","how","is","are","was","were","latest","news","result","results","match","vs"
]);
const ALIASES = new Map([
  ["كوبا","cuba"],["الزمالك","zamalek"],["زمالك","zamalek"],
  ["بيراميدز","pyramids"],["براميدز","pyramids"],["هافانا","havana"]
]);

export function researchTerms(value) {
  const normalized = String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[ًٌٍَُِّْـ]/g, "");
  const raw = normalized.match(/[\\p{L}\\p{N}]{2,}/gu) || [];
  const terms = [];
  for (const token of raw) {
    if (STOP_WORDS.has(token)) continue;
    const alias = ALIASES.get(token);
    for (const candidate of [token, alias].filter(Boolean)) {
      if (!terms.includes(candidate)) terms.push(candidate);
    }
  }
  return terms;
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function plainText(html) {
  return decodeEntities(String(html || "")
    .replace(/<!--[\\s\\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|canvas|iframe|template|form|nav|footer|header|aside)\\b[^>]*>[\\s\\S]*?<\\/\\1>/gi, " ")
    .replace(/<(?:br|\\/p|\\/div|\\/li|\\/h[1-6]|\\/article|\\/section|\\/main)\\b[^>]*>/gi, "\\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[\\t\\r ]+/g, " ")
    .replace(/\\n\\s*\\n+/g, "\\n")
    .trim();
}

export function scoreResearchRelevance(query, candidate) {
  const terms = researchTerms(query);
  if (!terms.length) return { score: 0, matched: [], total: 0, relevant: false };
  const haystack = String(candidate || "").toLowerCase()
    .normalize("NFKC")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي");
  const matched = terms.filter(term => haystack.includes(term));
  const ratio = matched.length / terms.length;
  const required = terms.length === 1 ? 1 : Math.min(2, Math.ceil(terms.length * 0.34));
  return {
    score: ratio,
    matched,
    total: terms.length,
    relevant: matched.length >= required && ratio >= 0.30
  };
}

export function extractReadablePage(html, fallbackTitle, query) {
  const source = String(html || "");
  const title = decodeEntities(
    (source.match(/<title\\b[^>]*>([\\s\\S]*?)<\\/title>/i) || [])[1] ||
    (source.match(/<meta\\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)/i) || [])[1] ||
    fallbackTitle || ""
  ).replace(/<[^>]+>/g, " ").trim().slice(0, 240);

  const description = decodeEntities(
    (source.match(/<meta\\b[^>]*name=["']description["'][^>]*content=["']([^"']+)/i) || [])[1] ||
    (source.match(/<meta\\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)/i) || [])[1] || ""
  );

  const cleaned = source
    .replace(/<!--[\\s\\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|canvas|iframe|template|form|nav|footer|header|aside)\\b[^>]*>[\\s\\S]*?<\\/\\1>/gi, " ");

  const mainMatch = cleaned.match(/<(article|main)\\b[^>]*>([\\s\\S]*?)<\\/\\1>/i);
  const bodyMatch = cleaned.match(/<body\\b[^>]*>([\\s\\S]*?)<\\/body>/i);
  const primaryHtml = mainMatch?.[2] || bodyMatch?.[1] || cleaned;
  let text = plainText(primaryHtml);
  if (description && !text.toLowerCase().includes(description.toLowerCase().slice(0, 50))) {
    text = description + "\\n" + text;
  }
  text = text.replace(/(?:[.#]?[a-zA-Z_-][\\w.#:-]*\\s*\\{[^{}]{0,500}\\})/g, " ")
    .replace(/\\b(?:display|font-family|font-size|line-height|margin|padding|border|background-color|webkit|stylesheet)\\s*:/gi, " ")
    .replace(/\\s+/g, " ")
    .trim()
    .slice(0, 12000);

  const relevance = scoreResearchRelevance(query, title + " " + text);
  return {
    title: title || fallbackTitle || "صفحة ويب",
    text,
    relevance
  };
}
