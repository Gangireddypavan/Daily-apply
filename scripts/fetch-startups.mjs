// DailyApply — startups collector for startups.html. Writes public/startups.json.
//   YC startups: every Y Combinator company that is hiring right now, from yc-oss (a public copy of YC's company
//   directory, refreshed daily: https://github.com/yc-oss/api). Each card links to the company's YC jobs page.
//   Recently funded: startups in India and worldwide that announced a pre-seed to Series B round, read from funding
//   headlines in open news feeds (Google News, TechCrunch, Inc42, YourStory). Kept FUNDED_KEEP_DAYS days.
// If a source can't be read, yesterday's data is kept.
// Run: node scripts/fetch-startups.mjs
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { feed, googleNews, dropPublisher, parseRaise, compact } from "./lib/news.mjs";

const ROOT = new URL("../", import.meta.url);
const OUT = new URL("public/startups.json", ROOT);
const YC_URL = "https://yc-oss.github.io/api/companies/hiring.json";
const ABOUT_MAX = 320;          // characters of the longer description kept for the details box
const FUNDED_KEEP_DAYS = 90;    // a funded startup stays listed this long after its news
const LATE_ROUNDS = ["Series C+", "Debt"];   // big companies: left out, this page is for small ones

let previous = null;
try { previous = JSON.parse(await readFile(OUT, "utf8")); } catch { /* first run */ }
const prevYc = new Map((previous?.yc?.companies || []).map((c) => [c.slug, c]));
const now = new Date().toISOString();

// "Winter 2025" → 20251, so batches sort by time
const SEASON = { winter: 1, spring: 2, summer: 3, fall: 4, autumn: 4 };
function batchKey(b) {
  const m = String(b || "").match(/(winter|spring|summer|fall|autumn)\s+(\d{4})/i);
  return m ? Number(m[2]) * 10 + SEASON[m[1].toLowerCase()] : 0;
}
function about(s) {
  s = String(s || "").replace(/\s+/g, " ").trim();
  if (s.length <= ABOUT_MAX) return s;
  const cut = s.slice(0, ABOUT_MAX);
  const end = cut.lastIndexOf(". ");
  return end > 120 ? cut.slice(0, end + 1) : cut.replace(/[\s,;:]+\S*$/, "") + "…";
}
const httpsOf = (u) => (!u ? null : /^https?:\/\//.test(u) ? u : "https://" + u);

async function yc() {
  const r = await fetch(YC_URL, { headers: { "user-agent": "dailyapply-job-feed" }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const list = await r.json();
  if (!Array.isArray(list) || list.length < 100) throw new Error("unexpected data");
  return list.filter((c) => c.isHiring && c.status !== "Inactive" && c.status !== "Acquired").map((c) => {
    const regions = c.regions || [];
    const where = [];
    if (regions.includes("India") || /\bindia\b/i.test(c.all_locations || "")) where.push("india");
    if (regions.includes("Fully Remote")) where.push("remote");
    else if (regions.includes("Remote") || regions.includes("Partly Remote")) where.push("partly");
    if (regions.includes("United States of America") || regions.includes("America / Canada")) where.push("us");
    if (regions.includes("Europe") || regions.includes("United Kingdom")) where.push("europe");
    const prev = prevYc.get(c.slug);
    return {
      slug: c.slug, name: c.name, one: (c.one_liner || "").trim(), about: about(c.long_description),
      web: httpsOf(c.website), logo: c.small_logo_thumb_url && !/missing/.test(c.small_logo_thumb_url) ? c.small_logo_thumb_url : null,
      loc: c.all_locations || "", where, team: c.team_size || null, batch: c.batch || "", bk: batchKey(c.batch),
      industry: c.industry || "Other", sub: String(c.subindustry || "").split(" -> ").pop() || null,
      tags: (c.tags || []).slice(0, 4), top: !!c.top_company,
      // the first day this list saw the company hiring; on the very first run nothing counts as new
      seen: prev ? prev.seen : prevYc.size ? now : null,
    };
  });
}

const out = { updated: now, yc: previous?.yc || { companies: [] } };
try {
  const companies = await yc();
  out.yc = { ok: true, source: YC_URL, companies };
  const n = (w) => companies.filter((c) => c.where.includes(w)).length;
  const fresh = companies.filter((c) => c.seen === now).length;
  console.log(`YC startups hiring: ${companies.length} · India ${n("india")} · fully remote ${n("remote")} · partly remote ${n("partly")} · 10 people or fewer ${companies.filter((c) => c.team && c.team <= 10).length}${previous ? ` · new since last run ${fresh}` : ""}`);
} catch (e) {
  out.yc = { ...out.yc, ok: false, error: String(e.message || e) };
  console.log(`Could not read the YC list (${e.message}); kept the previous ${out.yc.companies.length} companies`);
}

// ================= Recently funded (India and worldwide) =================
// Indian news sites: a startup found through them counts as Indian
// Indian startup-news sites: a startup they report on counts as Indian. (General Indian papers also cover foreign startups,
// so for them the headline itself must say India, an Indian city, or an amount in rupees.)
const INDIAN_PUBLISHER = /inc42|yourstory|entrackr|bw ?disrupt|vccircle|d2c insider|\bciol\b|startuppedia|indian ?startup ?news|startupstorymedia|ascendants|trak\.in|medianama|the ken|the morning context|startup ?talky|mercomindia|tice news|analytics india/i;
const INDIA_WORDS = /\bindia(n)?\b|bengaluru|bangalore|mumbai|delhi|gurugram|gurgaon|noida|pune|hyderabad|chennai|kolkata|ahmedabad|kochi|jaipur|₹|\brs\.?\s?[\d]|\bcrore\b|\blakh\b|\binr\b/i;
const MAX_USD = 100e6;   // rounds this big or bigger are big companies, not "small startups to get into"
const FUNDED_SOURCES = [
  { name: "Google News", url: googleNews('startup (raises OR secures OR lands OR closes) ("pre-seed" OR "seed round" OR "seed funding" OR "Series A" OR "Series B") when:7d', "US"), google: true },
  { name: "Google News India", url: googleNews('startup (raises OR secures OR bags) ("pre-seed" OR "seed round" OR "seed funding" OR "Series A" OR "pre-Series A" OR funding) when:7d', "IN"), google: true, india: true },
  { name: "TechCrunch", url: "https://techcrunch.com/category/startups/feed/" },
  { name: "Inc42", url: "https://inc42.com/feed/", india: true },
  { name: "YourStory", url: "https://yourstory.com/feed", india: true },
];

// Is this funded startup a YC company? Same name, and for short or common names ("Zo", "Formal") also a word in the
// headlines from the YC one-liner, so a namesake never gets another company's jobs link.
function ycMatch(c, ycBy) {
  const y = ycBy.get(compact(c.name));
  if (!y) return null;
  if (compact(c.name).length > 6) return y;
  const heads = c.news.map((n) => n.title.toLowerCase()).join(" ");
  return (y.one || "").toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && heads.includes(w)) ? y : null;
}

async function funded(prevList) {
  const report = [], found = [];
  for (const s of FUNDED_SOURCES) {
    try {
      const items = await feed(s.url);
      let n = 0;
      for (const it of items) {
        const title = s.google ? dropPublisher(it.title) : it.title;
        const r = parseRaise(title);
        if (!r || LATE_ROUNDS.includes(r.round) || (r.usd && r.usd >= MAX_USD)) continue;
        const src = s.google ? it.source || s.name : s.name;
        const india = INDIAN_PUBLISHER.test(src) || INDIA_WORDS.test(title) || (!!s.india && !s.google);
        found.push({ ...r, title, url: it.link, src, posted: it.posted, india });
        n++;
      }
      report.push({ name: s.name, ok: true, items: n });
    } catch (e) {
      report.push({ name: s.name, ok: false, error: String(e.message || e) });
    }
  }
  // merge by name ("Acme" and "Acme AI" are one company), oldest news first; keep what earlier runs found
  const byKey = new Map(prevList.map((c) => [c.key, { ...c, news: [...c.news] }]));
  const keyOf = (name) => { const k = compact(name); for (const old of byKey.keys()) if (k.length >= 5 && old.length >= 5 && (k.startsWith(old) || old.startsWith(k))) return old; return k; };
  for (const c of found.sort((a, b) => a.posted - b.posted)) {
    if (Date.now() - c.posted > FUNDED_KEEP_DAYS * 864e5 || compact(c.name).length < 2) continue;
    const key = keyOf(c.name);
    const news = { title: c.title, url: c.url, src: c.src, at: c.posted.toISOString() };
    const s = byKey.get(key);
    if (s) {
      if (!s.news.some((x) => x.url === c.url || x.title === c.title)) s.news.push(news);
      if (s.round === "Not stated" && c.round !== "Not stated") s.round = c.round;
      if (!s.amount && c.amount) { s.amount = c.amount; s.usd = c.usd || null; }
      if (c.india) s.india = true;
      continue;
    }
    byKey.set(key, { id: createHash("sha1").update(key).digest("hex").slice(0, 12), key, name: c.name, amount: c.amount, usd: c.usd || null, round: c.round, india: c.india, announced: news.at, news: [news] });
  }
  const ycBy = new Map(out.yc.companies.map((y) => [compact(y.name), y]));
  const list = [...byKey.values()]
    .filter((c) => Date.now() - new Date(c.announced) <= FUNDED_KEEP_DAYS * 864e5 && !LATE_ROUNDS.includes(c.round) && !(c.usd >= MAX_USD))
    .map((c) => { const y = ycMatch(c, ycBy); return y ? { ...c, yc: { slug: y.slug, batch: y.batch } } : (({ yc, ...rest }) => rest)(c); })
    .sort((a, b) => b.announced.localeCompare(a.announced));
  return { list, report };
}

{
  const prev = previous?.funded?.companies || [];
  const r = await funded(prev);
  const anyOk = r.report.some((x) => x.ok);
  out.funded = { ok: anyOk, keepDays: FUNDED_KEEP_DAYS, sources: r.report, companies: anyOk ? r.list : prev };
  const bad = r.report.filter((x) => !x.ok);
  const list = out.funded.companies;
  console.log(`Recently funded: ${list.length} startups (${list.filter((c) => c.india).length} in India) · new today ${list.filter((c) => !prev.some((p) => p.key === c.key)).length} · from ${r.report.filter((x) => x.ok).map((x) => `${x.name} ${x.items}`).join(", ")}`);
  if (bad.length) console.log(`  Could not read: ${bad.map((x) => `${x.name} (${x.error})`).join(", ")}`);
}

await writeFile(OUT, JSON.stringify(out) + "\n");
