// Daily job collector.
// Reads data/companies.json, pulls each company's PUBLIC job board (Greenhouse, Lever, Ashby),
// keeps tech roles in India or remote, and writes public/jobs.json for the website.
// Run: node scripts/fetch-jobs.mjs   (Node 18+; no packages needed)

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url);
const COMPANIES_FILE = new URL("data/companies.json", ROOT);
const OUT_FILE = new URL("public/jobs.json", ROOT);
const MAX_AGE_DAYS = 90;     // drop jobs posted longer ago than this (most still-open jobs are younger)
const CONCURRENCY = 8;       // companies fetched at the same time
const TIMEOUT_MS = 25000;

// ---------- Which roles count (matched against the job title) ----------
const EXCLUDE = /\b(manager|director|head of|vp\b|vice president|recruit|sales|account (executive|manager)|marketing|business development|developer relations|developer advocate|evangelist|support|customer|solutions? (engineer|architect|consultant)|technician|counsel|legal|finance|accountant|data cent(er|re)|partner|hardware|\bHW\b|mechanical|electrical)/i;
const ROLES = [
  ["AI / ML", (t) => /\b(AI|ML|LLM|LLMs|GenAI|NLP|MLOps)\b/.test(t) ||
    /machine learning|artificial intelligence|deep learning|computer vision|generative ai|applied scientist|research (engineer|scientist)|prompt engineer|inference|model (training|serving)/i.test(t)],
  ["Data", (t) => /data (analyst|scientist|engineer|analytics|science|platform|infrastructure|warehouse)|analytics engineer|business intelligence|\bBI (developer|engineer|analyst)\b|quantitative analyst|product analyst/i.test(t)],
  ["Full-stack", (t) => /full[\s-]?stack|\bMERN\b|\bMEAN\b/i.test(t)],
  ["Web development", (t) => /front[\s-]?end|web (developer|engineer)|\breact\b|next\.?js|angular|\bvue\b|back[\s-]?end|node\.?js|\bUI engineer/i.test(t)],
  ["Software developer", (t) => /software (engineer|developer|development engineer)|\bSDE\b|\bSWE\b|developer|programmer|member of technical staff|\bMTS\b|(platform|mobile|android|ios|infrastructure|systems|application|product|python|java|golang|go|c\+\+|ruby|rust|devops|cloud|site reliability|security) engineer\b/i.test(t)],
];
function roleOf(title) {
  if (EXCLUDE.test(title)) return null;
  for (const [name, test] of ROLES) if (test(title)) return name;
  return null;
}
function levelOf(title) {
  if (/\b(intern|internship|trainee|apprentice)\b/i.test(title)) return "Intern";
  if (/\b(senior|sr\.?|staff|principal|lead|architect|distinguished|III|IV)\b/i.test(title) || /\bSDE[\s-]?(3|4)\b/i.test(title)) return "Senior";
  if (/\b(junior|jr\.?|entry|graduate|grad|fresher|associate|early career|I|1)\b/i.test(title) || /SDE[\s-]?1\b/i.test(title)) return "Junior";
  return "Mid / not stated";
}

// ---------- Which places count ----------
// Order matters: the first match wins (Gurugram/Noida before the wider "Delhi NCR").
const INDIA_CITIES = [
  ["Bengaluru", /bengaluru|bangalore/i], ["Hyderabad", /hyderabad|secunderabad/i], ["Pune", /pune/i],
  ["Mumbai", /mumbai|navi mumbai|thane|bombay/i], ["Chennai", /chennai|madras/i],
  ["Gurugram", /gurugram|gurgaon/i], ["Noida", /noida|greater noida/i], ["Delhi NCR", /delhi|\bncr\b|ghaziabad|faridabad/i],
  ["Ahmedabad", /ahmedabad|gandhinagar/i], ["Kolkata", /kolkata|calcutta/i], ["Jaipur", /jaipur/i],
  ["Kochi", /kochi|cochin|ernakulam/i], ["Thiruvananthapuram", /thiruvananthapuram|trivandrum|technopark/i],
  ["Coimbatore", /coimbatore/i], ["Mysuru", /mysuru|mysore/i], ["Mangaluru", /mangaluru|mangalore/i],
  ["Chandigarh", /chandigarh|mohali|panchkula/i], ["Indore", /indore/i], ["Bhopal", /bhopal/i],
  ["Bhubaneswar", /bhubaneswar|bhubaneshwar/i], ["Nagpur", /nagpur/i], ["Visakhapatnam", /visakhapatnam|vizag/i],
  ["Vijayawada", /vijayawada/i], ["Lucknow", /lucknow/i], ["Vadodara", /vadodara|baroda/i], ["Surat", /surat\b/i],
  ["Goa", /\bgoa\b|panaji/i], ["Dehradun", /dehradun/i], ["Nashik", /nashik/i], ["Madurai", /madurai/i],
  ["Patna", /patna/i], ["Ranchi", /ranchi/i], ["Guwahati", /guwahati/i], ["Raipur", /raipur/i],
  ["Kanpur", /kanpur/i], ["Varanasi", /varanasi/i], ["Udaipur", /udaipur/i], ["Hubballi", /hubli|hubballi/i],
];
const INDIA = /\bindia\b/i;
// "Remote - Costa Rica" / "Remote (US)" = remote but tied to another country
const REMOTE_ELSEWHERE = /remote\s*[-–,(:]\s*(?!india|global|anywhere|worldwide|apac|asia)[a-z]/i;
const REMOTE = /remote|anywhere|worldwide|work from home|\bwfh\b|distributed/i;
const OTHER_REGION = /united states|\bUSA?\b|canada|\bUK\b|united kingdom|europe|\bEU\b|emea|\bamer\b|americas|latam|north america|south america|germany|france|spain|netherlands|ireland|poland|portugal|brazil|mexico|australia|new zealand|japan|singapore|philippines|israel|london|new york|san francisco|toronto|berlin|\bNYC\b|seattle|austin|boston|chicago|dubai|\bUAE\b|africa|nigeria|kenya|egypt|turkey|argentina|colombia|chile|sweden|denmark|norway|finland|switzerland|austria|italy|belgium|czech|romania|ukraine|serbia|greece|korea|taiwan|vietnam|indonesia|malaysia|thailand|hong kong|china|\bEST\b|\bPST\b|\bCET\b|pacific time|eastern time/i;
const GLOBAL = /anywhere|worldwide|global|\bapac\b|asia/i;

function placeOf(loc, { remote = false, country = "" } = {}) {
  const city = INDIA_CITIES.find(([, re]) => re.test(loc));
  const india = !!city || INDIA.test(loc) || country === "IN";
  const isRemote = remote || REMOTE.test(loc);
  if (india) {
    if (isRemote && !city) return { place: "Remote (India)", region: "remote-india", city: "" };
    return { place: (city ? city[0] : "India") + (isRemote ? " · Remote" : ""), region: isRemote ? "remote-india" : "india", city: city ? city[0] : "" };
  }
  // Remote (Global) only when the location text itself says remote/anywhere, without naming another country
  const saysRemote = REMOTE.test(loc) || /^\s*$/.test(loc);
  if (isRemote && saysRemote && !REMOTE_ELSEWHERE.test(loc) && (!OTHER_REGION.test(loc) || GLOBAL.test(loc)))
    return { place: "Remote (Global)", region: "remote-global", city: "" };
  return null;
}

// ---------- Fetch one company's board, normalized ----------
async function getJSON(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "dailyapply-job-feed" } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const FETCHERS = {
  async greenhouse(slug) {
    const d = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
    return d.jobs.map((j) => ({ jid: j.id, title: j.title, loc: j.location?.name || "", url: j.absolute_url, posted: j.first_published || j.updated_at }));
  },
  async lever(slug) {
    const d = await getJSON(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    return d.map((j) => ({
      jid: j.id, title: j.text,
      loc: [j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean).join("; "),
      remote: j.workplaceType === "remote", country: j.country || "",
      url: j.hostedUrl, posted: j.createdAt ? new Date(j.createdAt).toISOString() : null,
    }));
  },
  async ashby(slug) {
    const d = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${slug}`);
    return d.jobs.filter((j) => j.isListed !== false).map((j) => ({
      jid: j.id, title: j.title,
      loc: [j.location, ...(j.secondaryLocations || []).map((x) => x.location)].filter(Boolean).join("; "),
      remote: !!j.isRemote, url: j.jobUrl, posted: j.publishedAt,
    }));
  },
  async smartrecruiters(slug) {
    // Big companies have thousands of postings, so ask only for India ones, 100 per page.
    const out = [];
    for (let offset = 0; offset < 2000; offset += 100) {
      const d = await getJSON(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?country=in&limit=100&offset=${offset}`);
      for (const j of d.content || []) out.push({
        jid: j.id, title: j.name, loc: (j.location?.fullLocation || j.location?.city || "") + ", India",
        remote: !!j.location?.remote, country: "IN",
        url: `https://jobs.smartrecruiters.com/${slug}/${j.id}`, posted: j.releasedDate,
      });
      if (!d.content || d.content.length < 100) break;
    }
    return out;
  },
  async keka(slug) {
    // Keka careers pages (used by many Indian startups) have a public "embed jobs" list.
    // Its address needs the company's id, which is written in the careers page itself.
    const r = await fetch(`https://${slug}.keka.com/careers/`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "dailyapply-job-feed" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const id = (await r.text()).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (!id) throw new Error("no Keka careers id");
    const d = await getJSON(`https://${slug}.keka.com/careers/api/embedjobs/default/active/${id[0]}`);
    return d.map((j) => {
      const locs = (j.jobLocations || []).map((l) => [l.city, l.countryName].filter(Boolean).join(", "));
      return {
        jid: j.id, title: j.title,
        loc: locs.join("; ") || "India",
        remote: /remote|work from home/i.test(j.title + " " + locs.join(" ")),
        country: !locs.length || (j.jobLocations || []).some((l) => l.countryCode === "IN") ? "IN" : "",
        url: `https://${slug}.keka.com/careers/jobdetails/${j.id}`, posted: j.publishedOn,
      };
    });
  },
};
const BOARD_URL = { greenhouse: (s) => `https://job-boards.greenhouse.io/${s}`, lever: (s) => `https://jobs.lever.co/${s}`, ashby: (s) => `https://jobs.ashbyhq.com/${s}`, smartrecruiters: (s) => `https://careers.smartrecruiters.com/${s}`, keka: (s) => `https://${s}.keka.com/careers/` };
const SOURCE = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", smartrecruiters: "SmartRecruiters", keka: "Keka" };

// ---------- Main ----------
const companies = JSON.parse(await readFile(COMPANIES_FILE, "utf8"));
let previous = {};
try { for (const j of JSON.parse(await readFile(OUT_FILE, "utf8")).jobs) previous[j.id] = j.seen; } catch { /* first run */ }

const now = new Date();
const cutoff = now.getTime() - MAX_AGE_DAYS * 864e5;
const jobs = new Map();
const report = [];
const DEBUG = process.env.DEBUG === "1";
const stats = { tech: 0, place: 0, dropped: [] };
const seenKeys = new Set();

let next = 0;
async function worker() {
  while (next < companies.length) {
    const co = companies[next++];
    const row = { name: co.name, ats: co.ats, slug: co.slug, board: BOARD_URL[co.ats]?.(co.slug), total: 0, matched: 0, ok: true };
    try {
      if (!FETCHERS[co.ats]) throw new Error("unknown ats " + co.ats);
      const list = await FETCHERS[co.ats](co.slug);
      row.total = list.length;
      for (const j of list) {
        const role = roleOf(j.title || "");
        if (!role) continue;
        stats.tech++;
        const where = placeOf(j.loc || "", j);
        if (!where) { if (DEBUG && stats.dropped.length < 400) stats.dropped.push(j.loc); continue; }
        stats.place++;
        const posted = j.posted ? new Date(j.posted) : null;
        if (posted && posted.getTime() < cutoff) continue;
        // same company + title + place listed twice (e.g. on two job boards) = one job
        const dupKey = `${co.name}|${j.title}|${where.place}`.toLowerCase().replace(/\s+/g, " ");
        if (seenKeys.has(dupKey)) continue;
        seenKeys.add(dupKey);
        const id = createHash("sha1").update(`${co.ats}:${co.slug}:${j.jid}`).digest("hex").slice(0, 12);
        const seen = previous[id] || now.toISOString();
        jobs.set(id, {
          id, t: j.title.trim(), c: co.name, loc: j.loc, place: where.place, region: where.region, city: where.city,
          role, lvl: levelOf(j.title), src: SOURCE[co.ats], url: j.url,
          posted: posted && !isNaN(posted) ? posted.toISOString() : null, seen,
        });
        row.matched++;
      }
    } catch (e) {
      row.ok = false; row.error = String(e.message || e);
    }
    report.push(row);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const date = (j) => j.posted || j.seen;
const list = [...jobs.values()].sort((a, b) => date(b).localeCompare(date(a)));
report.sort((a, b) => b.matched - a.matched || a.name.localeCompare(b.name));
await mkdir(new URL("public/", ROOT), { recursive: true });
await writeFile(OUT_FILE, JSON.stringify({ updated: now.toISOString(), maxAgeDays: MAX_AGE_DAYS, companies: report, jobs: list }));

const failed = report.filter((r) => !r.ok);
console.log(`Saved ${list.length} jobs from ${report.length - failed.length}/${report.length} companies to public/jobs.json`);
const byRole = {}; for (const j of list) byRole[j.role] = (byRole[j.role] || 0) + 1;
console.log("By role:", JSON.stringify(byRole));
console.log(`Tech-role jobs seen: ${stats.tech} · in India/remote: ${stats.place} · posted in last ${MAX_AGE_DAYS} days: ${list.length}`);
if (DEBUG) { const c = {}; for (const l of stats.dropped) c[l] = (c[l] || 0) + 1; console.log("Top dropped locations:", Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 40)); }
if (failed.length) console.log("Could not read:", failed.map((f) => `${f.name} (${f.error})`).join(", "));
