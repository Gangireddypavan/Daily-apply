// Daily job collector.
// Reads data/companies.json, pulls each company's PUBLIC job board (Greenhouse, Lever, Ashby, SmartRecruiters,
// Keka, Workday), keeps tech roles in India or remote, and writes public/jobs.json for the website.
// It also notes which jobs from the last run were taken down by their company ("closed").
// Run: node scripts/fetch-jobs.mjs   (Node 18+; no packages needed)

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { levelOf, LEVELS } from "../public/experience.js";   // years asked → Intern / Fresher / 1–2 yrs / …

const ROOT = new URL("..", import.meta.url);
const COMPANIES_FILE = new URL("data/companies.json", ROOT);
const OUT_FILE = new URL("public/jobs.json", ROOT);
const MAX_AGE_DAYS = 90;     // drop jobs posted longer ago than this (most still-open jobs are younger)
const CONCURRENCY = 8;       // companies fetched at the same time (Workday ones go one at a time, see below)
const TIMEOUT_MS = 25000;
const CLOSED_KEEP_DAYS = 120; // how long to remember that a job closed
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
// Experience level comes from public/experience.js: the years a description asks for, else hints in the title.
// Bump LEVEL_RULES when those rules change, so the next run reads every description again instead of reusing
// yesterday's levels.
const LEVEL_RULES = 1;
const plain = (html) => String(html || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
  .replace(/&nbsp;/gi, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, "&").replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, ".\n").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ");
// SmartRecruiters' own level for a job, used only when the title and description say nothing
const SR_LEVEL = { internship: "Intern", entry_level: "Fresher", mid_senior_level: "3–4 yrs", director: "5+ yrs", executive: "5+ yrs" };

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
    // The list has no descriptions (asking for them all is ~3 MB a board), so one is fetched only for a job we keep.
    return d.jobs.map((j) => ({ jid: j.id, title: j.title, loc: j.location?.name || "", url: j.absolute_url, posted: j.first_published || j.updated_at,
      more: async () => plain((await getJSON(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${j.id}`)).content) }));
  },
  async lever(slug) {
    const d = await getJSON(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    return d.map((j) => ({
      jid: j.id, title: j.text,
      loc: [j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean).join("; "),
      remote: j.workplaceType === "remote", country: j.country || "",
      url: j.hostedUrl, posted: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      text: [j.descriptionPlain, ...(j.lists || []).map((l) => l.text + ".\n" + plain(l.content)), j.additionalPlain].filter(Boolean).join("\n"),
    }));
  },
  async ashby(slug) {
    const d = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${slug}`);
    return d.jobs.filter((j) => j.isListed !== false).map((j) => ({
      jid: j.id, title: j.title,
      loc: [j.location, ...(j.secondaryLocations || []).map((x) => x.location)].filter(Boolean).join("; "),
      remote: !!j.isRemote, url: j.jobUrl, posted: j.publishedAt, text: j.descriptionPlain || plain(j.descriptionHtml),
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
        url: `https://jobs.smartrecruiters.com/${slug}/${j.id}`, posted: j.releasedDate, hint: SR_LEVEL[j.experienceLevel?.id],
        more: async () => {   // the list has no description: fetch it for jobs we keep (the "about the company" part is left out)
          const s = (await getJSON(`https://api.smartrecruiters.com/v1/companies/${slug}/postings/${j.id}`)).jobAd?.sections || {};
          return plain([s.jobDescription?.text, s.qualifications?.text, s.additionalInformation?.text].join("\n"));
        },
      });
      if (!d.content || d.content.length < 100) break;
    }
    if (out.length >= 2000) out.partial = true;   // didn't read them all: don't call missing ones closed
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
        url: `https://${slug}.keka.com/careers/jobdetails/${j.id}`, posted: j.publishedOn, text: plain(j.description),
      };
    });
  },
  async workday(slug) {
    // slug = "tenant/wdN/site", from the careers address https://tenant.wdN.myworkdayjobs.com/site
    // Workday gives 20 jobs per request. Big companies list thousands worldwide, so ask for India only,
    // and only for tech job families (Engineering, Technology…) when the site has that filter: Sales, Finance,
    // Manufacturing and the like are skipped by Workday itself instead of being read page by page.
    const [tenant, wd, site] = slug.split("/");
    const host = `https://${tenant}.${wd}.myworkdayjobs.com`;
    const api = `${host}/wday/cxs/${tenant}/${site}/jobs`;
    await sleep(WORKDAY_GAP_MS);
    const first = await workdayPost(api, { appliedFacets: {}, limit: 20, offset: 0, searchText: "" });
    const india = workdayIndiaFilter(first.facets);
    const out = [];
    if (!india) return out;                               // no India jobs listed
    const appliedFacets = { ...india, ...workdayTechFilter(first.facets) };
    let total = Infinity;
    for (let offset = 0; offset < total && offset < WORKDAY_MAX; offset += 20) {
      await sleep(WORKDAY_GAP_MS);
      const d = await workdayPost(api, { appliedFacets, limit: 20, offset, searchText: "" });
      if (offset === 0) total = d.total || 0;            // Workday sends the total on the first page only
      const page = d.jobPostings || [];
      for (const j of page) {
        // "Bangalore, India", or "3 Locations": then the place is in the job's address (/job/India-Bangalore/...)
        const loc = /^\d+ locations?$/i.test(j.locationsText || "") || !j.locationsText
          ? (j.externalPath.split("/")[2] || "").replace(/-/g, " ") : j.locationsText;
        out.push({ jid: j.externalPath, title: j.title, loc, country: "IN", remote: /remote/i.test(loc),
          url: host + "/" + site + j.externalPath, posted: workdayPosted(j.postedOn) });
      }
      if (page.length < 20) break;
    }
    if (total > WORKDAY_MAX) out.partial = true;         // didn't read them all: don't call missing ones closed
    return out;
  },
};
// Workday refuses bursts ("429 Too Many Requests"), so its companies are read one at a time with a pause,
// and a refused request is tried again after 30 s and 90 s: shorter waits were tried and Workday answered almost
// no one. A company still refusing keeps its jobs from the last run and is tried again tomorrow.
// WORKDAY_MINUTES caps all Workday companies together (default 60); 0 skips Workday (the workflow does that on a push).
const WORKDAY_GAP_MS = 2000;
const WORKDAY_MAX = 600;                 // India tech jobs read per company at most
const WORKDAY_BUDGET_MS = Number(process.env.WORKDAY_MINUTES ?? 60) * 60000;
async function workdayPost(url, body) {
  for (const wait of [0, 30000, 90000]) {
    if (wait) await sleep(wait);
    const r = await fetch(url, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "dailyapply-job-feed" } });
    if (r.status === 429) continue;
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  throw new Error("HTTP 429 (too many requests)");
}
// Workday's own filters: a country filter set to India if the site has one, else every Indian city it lists
const WD_INDIA = /\bindia\b|bengaluru|bangalore|hyderabad|pune|chennai|mumbai|gurugram|gurgaon|noida|delhi|kolkata|ahmedabad|kochi|coimbatore|trivandrum|thiruvananthapuram|mysore|mysuru|jaipur|chandigarh/i;
function workdayIndiaFilter(facets) {
  let country = null; const cities = {};
  (function walk(list) {
    for (const f of list || []) for (const v of f.values || []) {
      if (v.facetParameter) { walk([v]); continue; }
      const name = (v.descriptor || "").trim();
      if (/^india$/i.test(name)) { if (!country || v.count > country.count) country = { p: f.facetParameter, id: v.id, count: v.count }; }
      else if (WD_INDIA.test(name)) (cities[f.facetParameter] = cities[f.facetParameter] || []).push(v.id);
    }
  })(facets);
  if (country) return { [country.p]: [country.id] };
  const p = Object.keys(cities).sort((a, b) => cities[b].length - cities[a].length)[0];
  return p ? { [p]: cities[p] } : null;
}
// The site's "job family" filter set to its tech families. Kept broad on purpose ("Silicon Hardware Engineering"
// stays in): each title is still checked by roleOf. A family is left out only when it is plainly not tech.
// No family filter on the site, or no tech family found: {} (read every India job, as before).
const WD_TECH = /engineer|software|technolog|\bIT\b|information|data|analytic|research|digital|develop|product|cloud|security|cyber|\bAI\b|machine learning|univ|intern|graduate|student|campus|early career|apprentice/i;
const WD_NOT_TECH = /sales|marketing|finance|legal|human|people|customer|manufactur|supply|construction|administrat|medical|clinical|quality|risk|banking|commercial|employee|corporate services|contract employee|business develop|program manag|project manag/i;
function workdayTechFilter(facets) {
  for (const f of facets || []) {
    if (!/jobFamilyGroup|jobFamily/i.test(f.facetParameter || "")) continue;
    const ids = (f.values || []).filter((v) => WD_TECH.test(v.descriptor || "") && !WD_NOT_TECH.test(v.descriptor || "")).map((v) => v.id);
    if (ids.length) return { [f.facetParameter]: ids };
  }
  return {};
}
// "Posted Today" / "Posted Yesterday" / "Posted 3 Days Ago" / "Posted 30+ Days Ago"
function workdayPosted(text = "") {
  const days = /today/i.test(text) ? 0 : /yesterday/i.test(text) ? 1 : +(text.match(/(\d+)\+?\s*days?/i) || [])[1];
  return Number.isFinite(days) ? new Date(Date.now() - days * 864e5).toISOString() : null;
}
const BOARD_URL = { greenhouse: (s) => `https://job-boards.greenhouse.io/${s}`, lever: (s) => `https://jobs.lever.co/${s}`, ashby: (s) => `https://jobs.ashbyhq.com/${s}`, smartrecruiters: (s) => `https://careers.smartrecruiters.com/${s}`, keka: (s) => `https://${s}.keka.com/careers/`,
  workday: (s) => { const [t, wd, site] = s.split("/"); return `https://${t}.${wd}.myworkdayjobs.com/${site}`; } };
const SOURCE = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", smartrecruiters: "SmartRecruiters", keka: "Keka", workday: "Workday" };

// ---------- Main ----------
// SKIP_ATS=workday node scripts/fetch-jobs.mjs   leaves those boards out (handy for a quick local test)
const skip = (process.env.SKIP_ATS || "").split(",").filter(Boolean);
const companies = JSON.parse(await readFile(COMPANIES_FILE, "utf8")).filter((c) => !skip.includes(c.ats));
let prevJobs = [], prevClosed = {}, prevRules = 0;
try { const d = JSON.parse(await readFile(OUT_FILE, "utf8")); prevJobs = d.jobs || []; prevClosed = d.closed || {}; prevRules = d.levelRules || 0; } catch { /* first run */ }
const previous = Object.fromEntries(prevJobs.map((j) => [j.id, j.seen]));
// A job kept from the last run keeps its level, so a description is fetched only once per job
const prevLevel = prevRules === LEVEL_RULES ? Object.fromEntries(prevJobs.map((j) => [j.id, { lvl: j.lvl, yrs: j.yrs || "" }])) : {};

const now = new Date();
const cutoff = now.getTime() - MAX_AGE_DAYS * 864e5;
const jobs = new Map();
const report = [];
const DEBUG = process.env.DEBUG === "1";
const stats = { tech: 0, place: 0, dropped: [], details: 0, detailFails: 0 };
const seenKeys = new Set();
const onBoard = new Set();      // ids of every job still on a board that was read in full today
const jobId = (co, jid) => createHash("sha1").update(`${co.ats}:${co.slug}:${jid}`).digest("hex").slice(0, 12);

async function worker(queue) {
  while (queue.length) {
    const co = queue.shift();
    const row = { name: co.name, ats: co.ats, slug: co.slug, board: BOARD_URL[co.ats]?.(co.slug), total: 0, matched: 0, ok: true };
    if (co.large) row.large = true;   // the jobs page's "Startups only" filter hides these
    try {
      if (!FETCHERS[co.ats]) throw new Error("unknown ats " + co.ats);
      if (co.ats === "workday" && Date.now() - started >= WORKDAY_BUDGET_MS)
        throw new Error(WORKDAY_BUDGET_MS ? "skipped today (Workday time limit)" : "not read in a quick update (jobs kept from the last full run)");
      const list = await FETCHERS[co.ats](co.slug);
      row.total = list.length;
      if (list.partial) row.partial = true;
      else for (const j of list) onBoard.add(jobId(co, j.jid));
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
        const id = jobId(co, j.jid);
        const seen = previous[id] || now.toISOString();
        let level = prevLevel[id];
        if (!level) {
          let text = j.text || "";
          if (!text && j.more) { try { text = await j.more(); stats.details++; } catch { stats.detailFails++; } }
          level = levelOf(j.title, text, j.hint);
        }
        jobs.set(id, {
          id, t: j.title.trim(), c: co.name, loc: j.loc, place: where.place, region: where.region, city: where.city,
          role, lvl: level.lvl, ...(level.yrs ? { yrs: level.yrs } : {}), src: SOURCE[co.ats], url: j.url,
          posted: posted && !isNaN(posted) ? posted.toISOString() : null, seen,
        });
        row.matched++;
      }
    } catch (e) {
      row.ok = false; row.error = String(e.message || e);
    }
    report.push(row);
    if (co.ats === "workday" || process.env.PROGRESS === "1")   // Workday is slow: show how it's going
      console.log(`  ${co.name} (${co.ats}): ${row.ok ? `${row.total} jobs read, ${row.matched} matching` : "could not read: " + row.error}`);
  }
}
// Start the Workday list at a different company each day, so the time limit and refusals don't always hit the same ones
const workdayQueue = companies.filter((c) => c.ats === "workday");
const day = Math.floor(now.getTime() / 864e5);
if (workdayQueue.length) workdayQueue.push(...workdayQueue.splice(0, day % workdayQueue.length));
const started = Date.now();
const otherQueue = companies.filter((c) => c.ats !== "workday");
await Promise.all([worker(workdayQueue), ...Array.from({ length: CONCURRENCY }, () => worker(otherQueue))]);

// ---------- Closed jobs ----------
// A job from the last run that is no longer on its company's board today was taken down: it's closed.
// Only boards read in full today count. If a board couldn't be read, its jobs from the last run are kept as they were.
const rowsByName = {};
for (const r of report) (rowsByName[r.name] = rowsByName[r.name] || []).push(r);
const closed = {};
for (const [id, at] of Object.entries(prevClosed)) if (now - new Date(at) < CLOSED_KEEP_DAYS * 864e5 && !jobs.has(id)) closed[id] = at;
let carried = 0, newlyClosed = 0;
for (const p of prevJobs) {
  if (jobs.has(p.id)) continue;
  const rows = rowsByName[p.c] || [];               // company removed from the list: just drop its jobs
  if (rows.some((r) => !r.ok)) {
    if (!(p.posted && new Date(p.posted) < cutoff)) {
      if (!LEVELS.includes(p.lvl)) { const l = levelOf(p.t); p.lvl = l.lvl; delete p.yrs; }   // saved under older level names
      jobs.set(p.id, p); carried++;
    }
  }
  else if (rows.length && !rows.some((r) => r.partial) && !onBoard.has(p.id)) { closed[p.id] = now.toISOString(); newlyClosed++; }
}

const date = (j) => j.posted || j.seen;
const list = [...jobs.values()].sort((a, b) => date(b).localeCompare(date(a)));
report.sort((a, b) => b.matched - a.matched || a.name.localeCompare(b.name));
await mkdir(new URL("public/", ROOT), { recursive: true });
await writeFile(OUT_FILE, JSON.stringify({ updated: now.toISOString(), maxAgeDays: MAX_AGE_DAYS, levelRules: LEVEL_RULES, companies: report, jobs: list, closed }));

const failed = report.filter((r) => !r.ok);
console.log(`Saved ${list.length} jobs from ${report.length - failed.length}/${report.length} companies to public/jobs.json`);
const byRole = {}; for (const j of list) byRole[j.role] = (byRole[j.role] || 0) + 1;
console.log("By role:", JSON.stringify(byRole));
const byLevel = {}; for (const j of list) byLevel[j.lvl] = (byLevel[j.lvl] || 0) + 1;
console.log("By experience:", JSON.stringify(byLevel), `· descriptions fetched: ${stats.details}` + (stats.detailFails ? `, failed: ${stats.detailFails}` : ""));
console.log(`Tech-role jobs seen: ${stats.tech} · in India/remote: ${stats.place} · posted in last ${MAX_AGE_DAYS} days: ${list.length}`);
console.log(`Closed since last run: ${newlyClosed} · remembered as closed: ${Object.keys(closed).length}` + (carried ? ` · kept from last run (board unreadable): ${carried}` : ""));
if (DEBUG) { const c = {}; for (const l of stats.dropped) c[l] = (c[l] || 0) + 1; console.log("Top dropped locations:", Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 40)); }
if (failed.length) console.log("Could not read:", failed.map((f) => `${f.name} (${f.error})`).join(", "));
