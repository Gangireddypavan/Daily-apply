// Daily job collector.
// Reads data/companies.json, pulls each company's PUBLIC job board (Greenhouse, Lever, Ashby, SmartRecruiters,
// Keka, Workday, Workable, Recruitee, Jobvite, JazzHR, iCIMS), keeps tech roles in India or remote, and writes
// public/jobs.json for the website. It also reads the public jobs page of every hiring YC startup with an office in
// India or remote work (the list comes from public/startups.json, written by scripts/fetch-startups.mjs).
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
  async yc(slug) {
    if (!ycStop && Date.now() - started >= YC_BUDGET_MS) ycStop = "skipped today (YC time limit)";
    if (ycStop) throw new Error(ycStop);
    let html;
    for (const wait of [0, 20000, 60000, -1]) {
      if (wait < 0) { ycStop = "skipped today (YC refused too many requests)"; throw new Error("HTTP 429"); }
      await sleep(wait || YC_GAP_MS);
      try { html = await getText(`https://www.ycombinator.com/companies/${encodeURIComponent(slug)}/jobs`); break; }
      catch (e) { if (!/429/.test(e.message)) throw e; }
    }
    const m = html.match(/data-page="([^"]+)"/);
    const list = m && JSON.parse(unescapeAttr(m[1])).props?.jobPostings;
    if (!Array.isArray(list)) throw new Error("no job list on the page");
    return list.filter((j) => YC_ROLES.includes(j.role)).map((j) => ({
      jid: j.id, title: j.title, ...ycPlace(j.location), url: "https://www.ycombinator.com" + j.url,
      posted: ycPosted(j.createdAt), hint: YC_LEVEL[j.minExperience] || "",
    }));
  },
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
  async workable(slug) {
    // apply.workable.com/acme: the public "jobs widget" list, descriptions included
    const d = await getJSON(`https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`);
    return (d.jobs || []).map((j) => {
      const locs = (j.locations?.length ? j.locations : [{ city: j.city, region: j.state, country: j.country, countryCode: "" }])
        .map((l) => [l.city, l.region, l.country].filter(Boolean).join(", "));
      return {
        jid: j.shortcode, title: j.title, loc: locs.join("; "), remote: !!j.telecommuting,
        country: /^india$/i.test(j.country || "") || (j.locations || []).some((l) => l.countryCode === "IN") ? "IN" : "",
        url: j.url || j.shortlink, posted: j.published_on || j.created_at, text: plain(j.description),
      };
    });
  },
  async recruitee(slug) {
    // acme.recruitee.com: public list of open offers, descriptions included
    const d = await getJSON(`https://${slug}.recruitee.com/api/offers/`);
    return (d.offers || []).map((j) => ({
      jid: j.id, title: j.title,
      loc: (j.locations?.length ? j.locations.map((l) => [l.city, l.state, l.country].filter(Boolean).join(", ")) : [j.location]).filter(Boolean).join("; "),
      remote: !!j.remote, country: j.country_code === "IN" || (j.locations || []).some((l) => l.country_code === "IN") ? "IN" : "",
      url: j.careers_url, posted: j.published_at ? String(j.published_at).replace(" UTC", "Z").replace(" ", "T") : j.created_at,
      text: plain([j.description, j.requirements].filter(Boolean).join("\n")),
    }));
  },
  async jobvite(slug) {
    // jobs.jobvite.com/acme: no JSON list, so read the search pages (50 jobs each). The list shows no date and
    // only "2 Locations" for multi-place jobs, so the job's own page (its JobPosting data) is read for a job we
    // might keep and haven't seen before. Jobs kept yesterday reuse yesterday's place and date.
    const out = [];
    for (let p = 0; p < JOBVITE_MAX_PAGES; p++) {
      const html = await getText(`https://jobs.jobvite.com/${slug}/search?p=${p}`);
      const rows = [...html.matchAll(/<td class="jv-job-list-name">\s*<a href="\/[^/"]+\/job\/(\w+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<td class="jv-job-list-location">([\s\S]*?)<\/td>/g)];
      for (const [, jid, rawTitle, rawLoc] of rows) {
        const title = plain(rawTitle).replace(/\s+/g, " ").trim(), listLoc = plain(rawLoc).replace(/[.\s]+/g, " ").trim();
        const url = `https://jobs.jobvite.com/${slug}/job/${jid}`;
        const more = async () => (await jobviteDetail(url)).text;
        const prev = prevById[jobId({ ats: "jobvite", slug }, jid)];
        const multi = /^\d+ locations?$/i.test(listLoc);
        if (prev) { out.push({ jid, title, loc: prev.loc, remote: /^remote/.test(prev.region || ""), url, posted: prev.posted, more }); continue; }
        if (roleOf(title) && (multi || placeOf(listLoc))) {
          try { const d = await jobviteDetail(url); out.push({ jid, title, url, ...d, loc: d.loc || listLoc }); continue; } catch { /* use the list */ }
        }
        out.push({ jid, title, loc: multi ? "" : listLoc, url, posted: null, more });
      }
      if (!/jv-pagination-next/.test(html) || !rows.length) return out;
    }
    out.partial = true;                                   // didn't read them all: don't call missing ones closed
    return out;
  },
  async jazzhr(slug) {
    // acme.applytojob.com/apply: one page with every open job (title + place). No dates are shown.
    const html = await getText(`https://${slug}.applytojob.com/apply`);
    return [...html.matchAll(/<li class="list-group-item">[\s\S]*?<a href="(https:\/\/[^"]+\/apply\/(\w+)\/[^"]*)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/li>\s*<\/ul>/g)]
      .map(([, url, jid, rawTitle, rest]) => {
        const loc = plain((rest.match(/fa-map-marker[^>]*><\/i>([^<]*)/) || [])[1]).trim();
        return { jid, title: plain(rawTitle).trim(), loc, url, posted: null,
          more: async () => { const t = await getText(url), i = t.indexOf('id="job-description"'); return i < 0 ? "" : plain(t.slice(i, t.indexOf("<footer", i) >>> 0)); } };
      });
  },
  async icims(slug) {
    // slug = the part before .icims.com, e.g. "careers-acme" for careers-acme.icims.com. Read the search pages.
    // Places look like "IN-KA-Bangalore" or "US-Remote". No dates are shown.
    const host = `https://${slug}.icims.com`, out = [];
    let pages = 1;
    for (let pr = 0; pr < pages && pr < ICIMS_MAX_PAGES; pr++) {
      const html = await getText(`${host}/jobs/search?pr=${pr}&in_iframe=1&searchRelation=keyword_all`);
      pages = +(html.match(/Page\s*\d+\s*of\s*(\d+)/i) || [])[1] || 1;
      const cards = html.split(/<li class="iCIMS_JobCardItem/).slice(1);
      for (const c of cards) {
        const a = c.match(/<a href="(https:\/\/[^"]+\/jobs\/(\d+)\/[^"?]*)[^"]*"[^>]*class="iCIMS_Anchor"[^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/);
        if (!a) continue;
        // Each company picks its own card fields: "Job Locations", or "Country" + "Location Name", sometimes "Posted Date"
        const tidy = (s) => plain(s).replace(/[.\s]+$/, "").replace(/\s+/g, " ").trim();
        const fields = [...c.matchAll(/iCIMS_JobHeaderField">([\s\S]*?)<\/dt>\s*<dd class="iCIMS_JobHeaderData">([\s\S]*?)<\/dd>/g)].map(([, k, v]) => [tidy(k), tidy(v)]);
        const places = [tidy((c.match(/Job Locations<\/span>\s*<span[^>]*>([\s\S]*?)<\/span>/) || [])[1]),
          ...fields.filter(([k]) => /location|city|state|country/i.test(k)).map(([, v]) => v)].filter(Boolean);
        const loc = places.join(", ");
        const country = /(^|[|,;]\s*)IN-/.test(loc) || fields.some(([k, v]) => /country/i.test(k) && /^(IN|India)$/i.test(v)) ? "IN" : "";
        const postedField = (fields.find(([k]) => /posted/i.test(k)) || [])[1], postedAt = postedField && new Date(postedField);
        out.push({ jid: a[2], title: plain(a[3]).trim(), loc, country, url: a[1], posted: postedAt && !isNaN(postedAt) ? postedAt.toISOString() : null,
          more: async () => { const t = await getText(a[1] + "?in_iframe=1"), i = t.indexOf("iCIMS_InfoMsg_Job"); return i < 0 ? "" : plain(t.slice(i, i + 30000)); } });
      }
      if (!cards.length) break;
    }
    if (pages > ICIMS_MAX_PAGES) out.partial = true;
    return out;
  },
};
const JOBVITE_MAX_PAGES = 40;   // 50 jobs a page
const ICIMS_MAX_PAGES = 25;     // about 20 jobs a page
async function getText(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "dailyapply-job-feed" } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}
// A Jobvite job page carries schema.org JobPosting data: date, every place, description
async function jobviteDetail(url) {
  const html = await getText(url);
  for (const [, block] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    let d; try { d = JSON.parse(block); } catch { continue; }
    d = Array.isArray(d) ? d.find((x) => x["@type"] === "JobPosting") : d;
    if (d?.["@type"] !== "JobPosting") continue;
    const places = [].concat(d.jobLocation || []).map((p) => { const a = p.address || {}; return [a.addressLocality, a.addressRegion, a.addressCountry?.name || a.addressCountry].filter(Boolean).join(", "); });
    return { loc: [...new Set(places)].join("; "), remote: d.jobLocationType === "TELECOMMUTE", posted: d.datePosted || null, text: plain(d.description) };
  }
  // Older page template (e.g. Nutanix): no JobPosting data and no date. The line under the title reads
  // "Team | Bangalore, India | Req.Num.: 123"; the description is its own block.
  const meta = (html.match(/<p class="jv-job-detail-meta">([\s\S]*?)<\/p>/) || [])[1] || "";
  const loc = meta.split(/<span class=['"]jv-inline-separator['"]><\/span>/).slice(1).map((s) => plain(s).replace(/\s+/g, " ").trim())
    .filter((s) => s && !/^req/i.test(s)).join("; ");
  const i = html.indexOf('<div class="jv-job-detail-description"'), end = html.indexOf("jv-job-detail-bottom", i);
  return { loc, posted: null, text: i < 0 ? "" : plain(html.slice(i, end > i ? end : i + 30000)) };
}
// ---------- YC startups: www.ycombinator.com/companies/{slug}/jobs ----------
// The page carries its job list as JSON (Inertia's data-page attribute). robots.txt allows these pages.
// Only engineering and science jobs are kept; the rest of the checks (title, place, age) are the same as for any board.
const YC_ROLES = ["eng", "science"];
// ycombinator.com lets a reader have about 15 pages a minute (tested: a longer pause between pages doesn't raise that),
// and answers "429 Too Many Requests" past it. So pages are read one at a time, and a refused page is tried again
// after 20 s and 60 s. If it still refuses, the rest wait until tomorrow (their jobs from the last run are kept).
// YC_MINUTES caps the time spent on YC pages (default 45: about 650 pages; it runs alongside Workday).
const YC_GAP_MS = 800;
const YC_BUDGET_MS = Number(process.env.YC_MINUTES ?? 45) * 60000;
let ycStop = "";
const YC_LEVEL = { "Any (new grads ok)": "Fresher", "1+ years": "1–2 yrs", "3+ years": "3–4 yrs", "5+ years": "5+ yrs", "6+ years": "5+ yrs", "11+ years": "5+ yrs" };
const unescapeAttr = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
// "Bengaluru, KA, IN / Remote (US)" → "Bengaluru, KA, India": a remote option tied to another country is dropped,
// "Remote (IN)" counts as remote in India, a bare "Remote" as remote anywhere.
function ycPlace(loc = "") {
  let remote = false;
  const parts = String(loc || "").split(/\s+\/\s+/).map((x) => x.trim()).filter(Boolean).filter((x) => {
    const m = x.match(/^remote\s*(?:\((.*)\))?$/i);
    if (!m) return true;
    if (!m[1] || /\bIN\b|india/i.test(m[1])) { remote = true; return !!m[1]; }
    return false;
  });
  const text = parts.join("; ").replace(/,\s*IN\b/g, ", India").replace(/^IN$/, "India");
  return { loc: text || (remote ? "Remote" : String(loc || "")), remote, country: /\bIN\b|india/i.test(text) ? "IN" : "" };
}
// "30 days", "about 1 month", "5 months", "2 hours" → a date that long ago
function ycPosted(ago = "") {
  const m = String(ago || "").match(/(\d+|an?|one)\s+(minute|hour|day|week|month|year)/i);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
  const ms = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 30 * 864e5, year: 365 * 864e5 }[m[2].toLowerCase()];
  return new Date(Date.now() - n * ms).toISOString();
}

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
  workday: (s) => { const [t, wd, site] = s.split("/"); return `https://${t}.${wd}.myworkdayjobs.com/${site}`; },
  workable: (s) => `https://apply.workable.com/${s}/`, recruitee: (s) => `https://${s}.recruitee.com/`, jobvite: (s) => `https://jobs.jobvite.com/${s}/jobs`,
  jazzhr: (s) => `https://${s}.applytojob.com/apply`, icims: (s) => `https://${s}.icims.com/jobs/search?ss=1`,
  yc: (s) => `https://www.ycombinator.com/companies/${s}/jobs` };
const SOURCE = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", smartrecruiters: "SmartRecruiters", keka: "Keka", workday: "Workday",
  workable: "Workable", recruitee: "Recruitee", jobvite: "Jobvite", jazzhr: "JazzHR", icims: "iCIMS", yc: "YC" };

// ---------- Main ----------
// SKIP_ATS=workday node scripts/fetch-jobs.mjs   leaves those boards out (handy for a quick local test)
const skip = (process.env.SKIP_ATS || "").split(",").filter(Boolean);
const companies = JSON.parse(await readFile(COMPANIES_FILE, "utf8")).filter((c) => !skip.includes(c.ats));
// Funded Hyderabad / AP startups whose public job board scripts/fetch-local.mjs found (public/local.json) are read too
try {
  const have = new Set(companies.map((c) => `${c.ats}:${c.slug}`.toLowerCase()));
  for (const s of JSON.parse(await readFile(new URL("public/local.json", ROOT), "utf8")).startups || []) {
    if (!s.board || skip.includes(s.board.ats) || have.has(`${s.board.ats}:${s.board.slug}`.toLowerCase())) continue;
    companies.push({ name: s.name, ats: s.board.ats, slug: s.board.slug, auto: true });
    have.add(`${s.board.ats}:${s.board.slug}`.toLowerCase());
  }
} catch { /* no local.json yet */ }
// Hiring YC startups with an office in India or remote work (public/startups.json). A company already in
// data/companies.json is read from its own board instead.
if (!skip.includes("yc")) try {
  const key = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, "");
  const names = new Set(companies.map((c) => key(c.name)));
  // India offices first, then fully remote, then partly remote: if YC stops answering, the most useful are read
  const rank = (y) => (y.where.includes("india") ? 0 : y.where.includes("remote") ? 1 : y.where.includes("partly") ? 2 : 9);
  const list = (JSON.parse(await readFile(new URL("public/startups.json", ROOT), "utf8")).yc?.companies || []).filter((y) => rank(y) < 9);
  // the partly-remote group starts at a different company each day, so a time limit doesn't always miss the same ones
  const partly = list.filter((y) => rank(y) === 2);
  if (partly.length) partly.push(...partly.splice(0, Math.floor(Date.now() / 864e5) % partly.length));
  for (const y of [...list.filter((y) => rank(y) < 2).sort((a, b) => rank(a) - rank(b)), ...partly]) {
    if (names.has(key(y.name))) continue;
    companies.push({ name: y.name, ats: "yc", slug: y.slug, yc: y.batch });
    names.add(key(y.name));
  }
} catch { /* no startups.json yet */ }
let prevJobs = [], prevClosed = {}, prevRules = 0;
try { const d = JSON.parse(await readFile(OUT_FILE, "utf8")); prevJobs = d.jobs || []; prevClosed = d.closed || {}; prevRules = d.levelRules || 0; } catch { /* first run */ }
const previous = Object.fromEntries(prevJobs.map((j) => [j.id, j.seen]));
const prevById = Object.fromEntries(prevJobs.map((j) => [j.id, j]));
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
    if (co.yc) row.yc = co.yc;        // a YC startup (its batch), read from its YC jobs page
    if (co.auto) row.auto = true;     // found from funding news (Hyderabad & AP page), not in data/companies.json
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
const ycQueue = companies.filter((c) => c.ats === "yc");
const otherQueue = companies.filter((c) => c.ats !== "workday" && c.ats !== "yc");
await Promise.all([worker(workdayQueue), ...Array.from({ length: CONCURRENCY }, () => worker(otherQueue)), worker(ycQueue)]);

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
