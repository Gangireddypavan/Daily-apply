// Shared by fetch-local.mjs (Hyderabad & AP) and fetch-startups.mjs (Startups page):
// reading RSS feeds, and spotting funding news in headlines ("Acme raises $3M seed round").

const UA = { "user-agent": "dailyapply-job-feed" };
export async function get(url, { timeout = 25000 } = {}) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}
export const decode = (s) => String(s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
export const text = (s) => decode(decode(s)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
export const compact = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// ---------- RSS ----------
export function rss(xml) {
  const now = new Date();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, x]) => {
    const tag = (t) => (x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "";
    const d = new Date(tag("pubDate"));
    return {
      title: text(tag("title")), link: text(tag("link")), desc: text(tag("description")),
      content: text(tag("content:encoded")).slice(0, 3000),
      cats: [...x.matchAll(/<category>([\s\S]*?)<\/category>/g)].map((m) => text(m[1])),
      source: text(tag("source")), posted: isNaN(d) ? now : d,
    };
  });
}
export async function feed(url, pages = 1) {
  const out = [];
  for (let p = 1; p <= pages; p++) {
    try { out.push(...rss(await get(p === 1 ? url : `${url}${url.includes("?") ? "&" : "?"}paged=${p}`))); }
    catch (e) { if (p === 1) throw e; break; }
  }
  return out;
}
// Google News search as RSS; edition "IN" (Indian news) or "US" (international news)
export const googleNews = (query, edition = "IN") =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-${edition}&gl=${edition}&ceid=${edition}:en`;
// Google News titles end in " - Publisher"
export const dropPublisher = (title) => title.replace(/\s+-\s+[^-]+$/, "");

// ---------- Funding headlines ----------
export const RAISE = /^(.*?)\s+(raises|raised|secures|secured|bags|nets|closes|closed|gets|receives|lands|mops up|picks up)\b(.*)$/i;
export const MONEY = /(₹|rs\.?|inr|\$|usd|us\$|€|eur|£|gbp)\s?[\d.,]+\s?(crore|cr\b|lakh|mn\b|million|m\b|bn\b|billion|k\b)?|[\d.,]+\s?(crore|cr\b|lakh|million|mn\b)/i;
export const ROUNDS = [["Pre-seed", /pre[\s-]?seed/i], ["Pre-Series A", /pre[\s-]?series[\s-]?a\b/i], ["Seed", /\bseed\b/i], ["Angel", /\bangel\b/i],
  ["Series A", /series[\s-]?a\b/i], ["Series B", /series[\s-]?b\b/i], ["Series C+", /series[\s-]?[c-h]\b|pre[\s-]?series[\s-]?[b-h]\b/i],
  ["Bridge", /\bbridge\b/i], ["Debt", /\bdebt\b|venture debt/i]];
// "Hyderabad defence startup Apollyon Dynamics" → "Apollyon Dynamics"
export function nameFrom(subject) {
  let s = subject.replace(/[‘’'"“”]/g, "'").trim()
    .replace(/^(exclusive|breaking|report|scoop|funding alert|update)\s*[:|-]\s*/i, "")        // "Exclusive: Straddle"
    .replace(/^[\w.&-]+-(founded|backed|led|born|origin)\s+/i, "");                           // "Lebanese-founded Burger Index"
  // a headline with no company name: "Seattle startup raises $6M", "Maritime nuclear start-up raises…"
  if (/\b(start-?ups?|firm|company|platform|maker|venture|biotech|fintech|edtech|healthtech|insurtech|proptech|agritech|deeptech|spacetech)$/i.test(s)) return null;
  // "Fig founder's Hercules", "Amsterdam's Noew" → the name after the possessive
  const poss = s.match(/^.*?\b[\w-]+'s\s+(?=[\w])/);
  if (poss && !/^(hyderabad|telangana|andhra|vizag|visakhapatnam|vijayawada)'s\s/i.test(s)) {
    s = s.slice(poss[0].length);
    if (/^[a-z]/.test(s) && !/\s/.test(s)) s = s.charAt(0).toUpperCase() + s.slice(1);   // lower-case brands: "noew" → "Noew"
  }
  const cut = s.match(/^.*\b(start-?ups?|based|firm|company|platform|maker|brand|venture|player|unicorn|co\.)\b\s+/i);
  if (cut) { if (/start-?ups$/i.test(cut[1])) return null; s = s.slice(cut[0].length); }
  s = s.replace(/^(hyderabad|telangana|andhra|vizag|visakhapatnam|vijayawada)('s)?\s+/i, "").replace(/[,:;]+$/, "").trim();
  if (!s || s.split(/\s+/).length > 4 || !/^[A-Z0-9]/.test(s) || /^(the|a|an|this|how|why|what|india|indian|five|four|three|two)\b/i.test(s)) return null;
  return s;
}
// "Acme raises $3M seed round led by X" → { name: "Acme", amount: "$3M", round: "Seed" }
export function parseRaise(title) {
  const m = title.match(RAISE);
  if (!m) return null;
  const rest = m[3];
  if (!MONEY.test(rest) && !/funding|round|seed|investment/i.test(rest)) return null;
  if (!/funding|round|seed|angel|series|crore|million|mn\b|\$|₹|€|£|rs\.?|led by|from|investors?/i.test(rest)) return null;
  const name = nameFrom(m[1]);
  if (!name) return null;
  // "raises funding, lifting its valuation to $1.5B": a valuation is not the amount raised
  const beforeValuation = rest.split(/\b(?:at an?|lifting its|its)?\s*(?:valuation|valued)\b/i)[0];
  const amount = (beforeValuation.match(MONEY) || [""])[0].replace(/\s+/g, " ").trim();
  return { name, amount, usd: usdOf(amount), round: (ROUNDS.find(([, re]) => re.test(rest)) || ["Not stated"])[0] };
}
// Rough US-dollar value of "$4.5M", "₹6.3 crore", "€400k", "90 million", for size filtering only; null if unknown
export function usdOf(amount) {
  const m = String(amount || "").toLowerCase().match(/(₹|rs\.?|inr|\$|usd|us\$|€|eur|£|gbp)?\s?([\d.,]+)\s?(crore|cr\b|lakh|mn\b|million|m\b|bn\b|billion|k\b)?/);
  if (!m) return null;
  const n = parseFloat(m[2].replace(/,/g, ""));
  if (!isFinite(n)) return null;
  const rate = /₹|rs|inr/.test(m[1] || "") || /crore|cr|lakh/.test(m[3] || "") ? 0.012 : /€|eur/.test(m[1] || "") ? 1.08 : /£|gbp/.test(m[1] || "") ? 1.27 : 1;
  const unit = { crore: 1e7, cr: 1e7, lakh: 1e5, mn: 1e6, million: 1e6, m: 1e6, bn: 1e9, billion: 1e9, k: 1e3 }[(m[3] || "").trim()] || 1;
  return Math.round(n * unit * rate);
}
