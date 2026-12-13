// Hyderabad & Andhra Pradesh collector: walk-in drives and freshly funded startups.
// Reads open feeds (RSS) and public job-board APIs; writes public/local.json for hyderabad.html. When a freshersnow
// walk-in post has no date in its feed, the post page itself is read for the drive date (its robots.txt allows it).
// Only a title, dates and link are kept; the page sends you to the original post.
// Run: node scripts/fetch-local.mjs   (Node 18+; no packages needed). The daily workflow runs it before fetch-jobs.mjs,
// which then also reads the job boards found here for funded startups.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url);
const OUT_FILE = new URL("public/local.json", ROOT);
const JOBS_FILE = new URL("public/jobs.json", ROOT);
const TIMEOUT_MS = 25000;
const UNDATED_WALKIN_DAYS = 7;   // a walk-in post with no drive date is shown for this many days
const STARTUP_KEEP_DAYS = 180;   // funded startups stay listed this long after the news
const BOARD_RECHECK_DAYS = 14;   // look for a startup's job board again after this many days if none was found
const DAY = 864e5;

const now = new Date();
const today = now.toISOString().slice(0, 10);
const UA = { "user-agent": "dailyapply-job-feed" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, { timeout = TIMEOUT_MS } = {}) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}
const decode = (s) => String(s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const text = (s) => decode(decode(s)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const compact = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const idOf = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);
const q = encodeURIComponent;

// ---------- RSS ----------
function rss(xml) {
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
async function feed(url, pages = 1) {
  const out = [];
  for (let p = 1; p <= pages; p++) {
    try { out.push(...rss(await get(p === 1 ? url : `${url}${url.includes("?") ? "&" : "?"}paged=${p}`))); }
    catch (e) { if (p === 1) throw e; break; }
  }
  return out;
}
const googleNews = (query) => `https://news.google.com/rss/search?q=${q(query)}&hl=en-IN&gl=IN&ceid=IN:en`;

// ---------- Places: Hyderabad, rest of Telangana, Andhra Pradesh ----------
const PLACES = [
  ["Hyderabad", "TG", /hyderabad|secunderabad|cyberabad|gachibowli|hi-?tech city|hitec city|madhapur|kondapur|kukatpally|\bkphb\b|ameerpet|begumpet|uppal|nampally|mehdipatnam|masab ?tank|\blb nagar|banjara hills|jubilee hills|shamshabad|kokapet|nanakramguda|financial district|manikonda|miyapur|bahadurpally|raidurg|somajiguda|dilsukhnagar|tolichowki|himayatnagar|panjagutta|punjagutta|malakpet|kompally|patancheru|\bt-hub\b/i],
  ["Warangal", "TG", /warangal|hanamkonda/i], ["Karimnagar", "TG", /karimnagar/i], ["Nizamabad", "TG", /nizamabad/i], ["Khammam", "TG", /khammam/i],
  ["Visakhapatnam", "AP", /visakhapatnam|vizag|vishakhapatnam/i], ["Vijayawada", "AP", /vijayawada/i], ["Guntur", "AP", /guntur/i],
  ["Tirupati", "AP", /tirupati/i], ["Kakinada", "AP", /kakinada/i], ["Amaravati", "AP", /amaravati/i], ["Nellore", "AP", /nellore/i],
  ["Rajahmundry", "AP", /rajahmundry|rajamahendravaram/i], ["Kurnool", "AP", /kurnool/i], ["Anantapur", "AP", /anantapur/i],
  ["Telangana", "TG", /telangana/i], ["Andhra Pradesh", "AP", /andhra pradesh|\bAP\b(?= govt| government|SSDC)|apssdc/i],
];
function placeOf(...texts) {
  for (const t of texts) for (const [name, state, re] of PLACES) if (re.test(t || "")) return { place: name, state };
  return null;
}

// ---------- Dates written in posts: "10 to 19 December 2026", "December 15", "15-12-2026" ----------
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const ORD = "(?:st|nd|rd|th)?";
function datesIn(s, posted) {
  const found = [];
  const add = (d, m, y) => {
    const mi = typeof m === "number" ? m : MONTHS.indexOf(m.slice(0, 3).toLowerCase());
    if (mi < 0 || d < 1 || d > 31) return;
    let year = y ? +(String(y).length === 2 ? "20" + y : y) : posted.getUTCFullYear();
    let t = Date.UTC(year, mi, d);
    if (!y && t < posted - 60 * DAY) t = Date.UTC(year + 1, mi, d);   // "January 5" in a December post
    if (t >= posted - 15 * DAY && t <= +posted + 75 * DAY) found.push(t);
  };
  let m;
  // (?!\d) keeps "December 2026" from being read as "December 20"
  const range = new RegExp(`\\b(\\d{1,2})(?!\\d)${ORD}\\s*(?:to|-|–|&|and)\\s*(\\d{1,2})(?!\\d)${ORD}\\s+${MON}\\b\\.?,?\\s*(\\d{4})?`, "gi");
  while ((m = range.exec(s))) { add(+m[1], m[3], m[4]); add(+m[2], m[3], m[4]); }
  const dm = new RegExp(`\\b(\\d{1,2})(?!\\d)${ORD}\\s+${MON}\\b\\.?,?\\s*(\\d{4})?`, "gi");
  while ((m = dm.exec(s))) add(+m[1], m[2], m[3]);
  const md = new RegExp(`\\b${MON}\\b\\.?\\s+(\\d{1,2})(?!\\d)${ORD}(?:\\s*(?:to|-|–)\\s*(\\d{1,2})(?!\\d)${ORD})?,?\\s*(\\d{4})?`, "gi");
  while ((m = md.exec(s))) { add(+m[2], m[1], m[4]); if (m[3]) add(+m[3], m[1], m[4]); }
  const num = /\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2})\b/g;
  while ((m = num.exec(s))) add(+m[1], +m[2] - 1, m[3]);
  return found;
}
const ymd = (t) => new Date(t).toISOString().slice(0, 10);

// ================= Walk-in drives =================
// Blog posts are already in a "walk-in" category; news headlines must say walk-in drive / interview or job mela
const WALK = /walk[\s-]?ins?\b|walkin|job mela|job fair|mega job|recruitment drive|placement drive|hiring drive/i;
const WALK_NEWS = /walk[\s-]?in (drive|interview|recruitment)|walkin (drive|interview)|job mela|job fair|mega job|recruitment drive|placement drive|employment (fair|mela)/i;
const OFF_CAMPUS = /off[\s-]?campus/i;   // online applications, not walk-ins
const MELA = /job mela|job fair|mega job|rozgar|employment (fair|mela)/i;
const IT = /developer|software|programmer|python|java\b|javascript|react|angular|node\.?js|\.net|full[\s-]?stack|front[\s-]?end|back[\s-]?end|devops|cloud|data (analyst|scien|engineer)|machine learning|\bAI\b|\bML\b|tester|testing|\bQA\b|\bSAP\b|salesforce|ui\s*\/\s*ux|web design|cyber|network engineer|php|flutter|android|\bios\b|\bsql\b|power bi|tableau|(software|test|qa|cloud|devops|it|system|network|security|data) engineer/i;
const NON_IT = /non[\s-]?(tech|it|engineering)\b|voice|bpo|back office|customer (care|service|support)|telecall|collection|sales|hr\b|recruiter|accounts?\b|finance|banking|insurance|nurse|pharma|driver|delivery|security guard/i;

async function walkins(prevWalkins, prevJobs) {
  const items = [];   // { title, link, posted, desc, cats, src, company }
  const tries = [
    ["freshersnow", async () => (await feed("https://www.freshersnow.com/feed/", 3)).filter((i) => i.cats.some((c) => /walk/i.test(c)) || WALK.test(i.title))
      .map((i) => ({ ...i, src: "freshersnow", company: (i.title.match(/^(.*?)\s+walk[\s-]?in/i) || [])[1] }))],
    ["job4freshers", async () => (await feed("https://job4freshers.co.in/feed/", 3)).filter((i) => i.cats.some((c) => /walk/i.test(c)) || WALK.test(i.title))
      .map((i) => ({ ...i, src: "job4freshers", company: (i.title.match(/^(.*?)\s+walk[\s-]?in/i) || [])[1] }))],
    ["Telangana Today", async () => (await feed("https://telanganatoday.com/feed")).filter((i) => WALK_NEWS.test(i.title)).map((i) => ({ ...i, src: "Telangana Today" }))],
    ["Google News", async () => (await feed(googleNews(`("walk-in" OR walkin OR "job mela" OR "job fair" OR "recruitment drive") (Hyderabad OR Telangana OR Visakhapatnam OR Vizag OR Vijayawada OR Guntur OR Tirupati OR Kakinada OR "Andhra Pradesh") when:7d`)))
      .map((i) => ({ ...i, title: i.title.replace(/\s+-\s+[^-]+$/, ""), src: i.source || "Google News" })).filter((i) => WALK_NEWS.test(i.title))],
  ];
  const report = [];
  for (const [name, run] of tries) {
    try { const got = await run(); items.push(...got); report.push({ name, ok: true, items: got.length }); }
    catch (e) { report.push({ name, ok: false, error: String(e.message || e) }); }
  }
  // walk-in jobs already on the company job boards read by fetch-jobs.mjs
  for (const j of prevJobs) if (WALK.test(j.t) && placeOf(j.loc, j.place))
    items.push({ title: j.t, link: j.url, posted: new Date(j.posted || j.seen), desc: j.loc, cats: [], src: j.src, company: j.c });

  const out = new Map();
  for (const it of items) {
    if (OFF_CAMPUS.test(it.title) && !/walk[\s-]?in|walkin/i.test(it.title)) continue;
    const where = placeOf(it.title) || placeOf(it.desc, it.cats.join(" "));
    if (!where) continue;
    let dates = datesIn(`${it.title} . ${it.desc} . ${it.content || ""}`, it.posted);
    // freshersnow's feed has no dates: read them from the post itself (only for Hyderabad / AP drives)
    if (!dates.length && it.src === "freshersnow") {
      try {
        const page = await get(it.link), i = page.search(/class="[^"]*(entry-content|post-content|td-post-content)/);
        dates = datesIn(text(page.slice(i < 0 ? 0 : i, (i < 0 ? 0 : i) + 15000)), it.posted);
        await sleep(500);
      } catch { /* keep it undated */ }
    }
    const from = dates.length ? ymd(Math.min(...dates)) : null, to = dates.length ? ymd(Math.max(...dates)) : null;
    const expires = to || ymd(+it.posted + UNDATED_WALKIN_DAYS * DAY);
    if (expires < today) continue;
    const blob = `${it.title} ${it.cats.join(" ")}`;
    const kind = MELA.test(it.title) ? "Job mela" : IT.test(it.title) && !/non[\s-]?(tech|it)/i.test(blob) ? "IT" : NON_IT.test(blob) || !IT.test(blob) ? "Non-IT" : "IT";
    const company = (it.company || "").replace(/\s+\d{4}$/, "").trim();
    // blogs copy each other: same company + place (or same news title) = one drive
    const key = company ? `${compact(company)}|${where.place}` : compact(it.title).slice(0, 60);
    const prev = out.get(key);
    if (prev) {
      if (prev.src !== it.src && !prev.also.some((a) => a.url === it.link || a.src === it.src) && prev.url !== it.link) prev.also.push({ src: it.src, url: it.link });
      if (!prev.from && from) Object.assign(prev, { from, to, expires });
      continue;
    }
    const id = idOf(key);
    out.set(key, {
      id, title: it.title.replace(/\s+20\d{2}(?=\s|$)/, "").trim(), company, place: where.place, state: where.state, kind,
      from, to, expires, posted: (prevWalkins[id]?.posted) || it.posted.toISOString(), url: it.link, src: it.src, also: [],
    });
  }
  // keep yesterday's drives that are still running but have dropped off the feeds
  for (const w of Object.values(prevWalkins)) {
    const key = w.company ? `${compact(w.company)}|${w.place}` : compact(w.title).slice(0, 60);
    if (!out.has(key) && w.expires >= today) out.set(key, w);
  }
  return { list: [...out.values()], report };
}

// ================= Funded startups =================
const RAISE = /^(.*?)\s+(raises|raised|secures|secured|bags|nets|closes|closed|gets|receives|lands|mops up|picks up)\b(.*)$/i;
const MONEY = /(₹|rs\.?|inr|\$|usd|us\$)\s?[\d.,]+\s?(crore|cr\b|lakh|mn\b|million|m\b|bn\b|billion|k\b)?|[\d.,]+\s?(crore|cr\b|lakh|million|mn\b)/i;
const ROUNDS = [["Pre-seed", /pre[\s-]?seed/i], ["Pre-Series A", /pre[\s-]?series[\s-]?a\b/i], ["Seed", /\bseed\b/i], ["Angel", /\bangel\b/i],
  ["Series A", /series[\s-]?a\b/i], ["Series B", /series[\s-]?b\b/i], ["Series C+", /series[\s-]?[c-h]\b|pre[\s-]?series[\s-]?[b-h]\b/i],
  ["Bridge", /\bbridge\b/i], ["Debt", /\bdebt\b|venture debt/i]];
// "Hyderabad defence startup Apollyon Dynamics" → "Apollyon Dynamics"
function nameFrom(subject) {
  let s = subject.replace(/[‘’'"“”]/g, "'").trim();
  const cut = s.match(/^.*\b(start-?ups?|based|firm|company|platform|maker|brand|venture|player|unicorn|co\.)\b\s+/i);
  if (cut) { if (/start-?ups$/i.test(cut[1])) return null; s = s.slice(cut[0].length); }
  s = s.replace(/^(hyderabad|telangana|andhra|vizag|visakhapatnam|vijayawada)('s)?\s+/i, "").replace(/[,:;]+$/, "").trim();
  if (!s || s.split(/\s+/).length > 4 || !/^[A-Z0-9]/.test(s) || /^(the|a|an|this|how|why|what|india|indian|five|four|three|two)\b/i.test(s)) return null;
  return s;
}
function parseRaise(title) {
  const m = title.match(RAISE);
  if (!m) return null;
  const rest = m[3];
  if (!MONEY.test(rest) && !/funding|round|seed|investment/i.test(rest)) return null;
  if (!/funding|round|seed|angel|series|crore|million|mn\b|\$|₹|rs\.?|led by|from|investors?/i.test(rest)) return null;
  const name = nameFrom(m[1]);
  if (!name) return null;
  return { name, amount: (rest.match(MONEY) || [""])[0].replace(/\s+/g, " ").trim(), round: (ROUNDS.find(([, re]) => re.test(rest)) || ["Not stated"])[0] };
}
const LOCAL_QUERY = 'Hyderabad OR Telangana OR Visakhapatnam OR Vizag OR Vijayawada OR Guntur OR Tirupati OR Kakinada OR Amaravati OR "Andhra Pradesh"';

async function startups(prev) {
  const report = [], candidates = [];
  const sources = [
    ["Google News", googleNews(`(Hyderabad OR Telangana OR "Andhra Pradesh" OR Visakhapatnam OR Vizag OR Vijayawada OR Guntur OR Tirupati OR Kakinada OR Amaravati) startup (raises OR secures OR bags OR funding OR "seed round") when:30d`), true],
    ["Telangana Today", "https://telanganatoday.com/feed", false],
    ["Inc42", "https://inc42.com/feed/", false],
    ["YourStory", "https://yourstory.com/feed", false],
  ];
  for (const [name, url, isGoogle] of sources) {
    try {
      const items = await feed(url);
      let n = 0;
      for (const it of items) {
        const title = isGoogle ? it.title.replace(/\s+-\s+[^-]+$/, "") : it.title;
        const r = parseRaise(title);
        if (r) { candidates.push({ ...r, title, url: it.link, src: isGoogle ? it.source || name : name, posted: it.posted }); n++; }
      }
      report.push({ name, ok: true, items: n });
    } catch (e) { report.push({ name, ok: false, error: String(e.message || e) }); }
  }

  // merge by name ("Cosmoserve" and "Cosmoserve Space" are one company); keep the earliest news
  const byKey = new Map(Object.values(prev.startups).map((s) => [s.key, { ...s }]));
  const keyOf = (name) => { const k = compact(name); for (const old of byKey.keys()) if (k.length >= 5 && old.length >= 5 && (k.startsWith(old) || old.startsWith(k))) return old; return k; };
  const fresh = new Map();
  for (const c of candidates.sort((a, b) => a.posted - b.posted)) {
    if (now - c.posted > STARTUP_KEEP_DAYS * DAY) continue;
    const key = keyOf(c.name);
    const s = byKey.get(key) || fresh.get(key);
    const news = { title: c.title, url: c.url, src: c.src, at: c.posted.toISOString() };
    if (s) {
      if (!s.news.some((n) => n.url === c.url || n.title === c.title)) s.news.push(news);
      if (s.round === "Not stated" && c.round !== "Not stated") s.round = c.round;
      if (!s.amount && c.amount) s.amount = c.amount;
      continue;
    }
    fresh.set(key, { id: idOf(key), key, name: c.name, amount: c.amount, round: c.round, announced: news.at, news: [news] });
    byKey.set(key, fresh.get(key));
  }

  // Is it really a Telangana / Andhra Pradesh company? Yes when a headline says "Hyderabad-based X" / "Hyderabad
  // startup X" / "Hyderabad's X", or when two different headlines put X and the same place together.
  // ("Airbound plans drone flights across Andhra Pradesh" alone is not enough.) Checked once per company, then remembered.
  const rejected = { ...prev.rejected };
  for (const [k, at] of Object.entries(rejected)) if (now - new Date(at) > STARTUP_KEEP_DAYS * DAY) delete rejected[k];
  const result = [];
  for (const s of byKey.values()) {
    if (now - new Date(s.announced) > STARTUP_KEEP_DAYS * DAY) continue;
    if (rejected[s.key]) continue;
    if (!s.place) {
      let titles = s.news.map((n) => n.title), where = localHome(titles, s.name, true);
      if (!where) {
        try {
          const hits = rss(await get(googleNews(`"${s.name}" (${LOCAL_QUERY})`)));
          titles = [...new Set(titles.concat(hits.map((h) => h.title.replace(/\s+-\s+[^-]+$/, ""))))];
          where = localHome(titles, s.name);
          await sleep(800);
        } catch { continue; }   // try again tomorrow
      }
      if (!where) { rejected[s.key] = now.toISOString(); continue; }
      if (process.env.DEBUG === "1") console.log(`  local: ${s.name} → ${where.place} (${where.why})`);
      delete where.why;
      Object.assign(s, where);
    }
    result.push(s);
  }
  return { list: result, rejected, report };
}
// "Hyderabad-based X", "Hyderabad's X", "Hyderabad defence startup X"
const homeIn = (re, t) => { const p = `(?:${re.source})`; return new RegExp(`${p}(?:'s|[\\s-]+based|[\\s-]+headquartered)|${p}(?:[\\s-]+[\\w&.-]+){0,3}?[\\s-]+(?:start-?up|firm|company)\\b`, "i").test(t); };
const ELSEWHERE = /\b(?:bengaluru|bangalore|mumbai|delhi|gurugram|gurgaon|noida|pune|chennai|kolkata|ahmedabad|kochi|jaipur|indore|chandigarh|bhubaneswar|coimbatore|singapore|dubai|san francisco|silicon valley|new york|london)\b/;
// strongOnly: only "X-based" style headlines count (used before the wider search, which may show "Bengaluru-based X")
function localHome(titles, name, strongOnly = false) {
  const own = titles.filter((t) => t.toLowerCase().includes(name.toLowerCase()));
  for (const t of own) for (const [place, state, re] of PLACES) if (homeIn(re, t)) return { place, state, why: t };
  if (strongOnly) return null;
  if (own.some((t) => homeIn(new RegExp(ELSEWHERE.source, "i"), t))) return null;   // "Bengaluru-based Airbound … in Andhra Pradesh"
  const counts = {};
  for (const t of own) { const w = placeOf(t); if (w) (counts[w.place] = counts[w.place] || { ...w, n: 0, t: [] }).n++, counts[w.place].t.push(t); }
  const best = Object.values(counts).sort((a, b) => b.n - a.n)[0];
  return best && best.n >= 2 ? { place: best.place, state: best.state, why: best.t.join(" || ") } : null;
}

// ---------- Find a funded startup's public job board ----------
// Boards that give their own company name are matched by name; Lever, Ashby and Keka only by the exact company name as slug.
function slugsFor(name) {
  const words = name.toLowerCase().replace(/[^a-z0-9\s.-]/g, "").split(/[\s.]+/).filter(Boolean);
  const full = words.join(""), hyph = words.join("-");
  const first = words[0] && words[0].length >= 4 && words.length > 1 ? words[0] : null;
  return { strict: [...new Set([full, hyph])], loose: first ? [first] : [] };
}
const nameMatches = (boardName, name) => { const b = compact(boardName), n = compact(name), f = compact(name.split(/\s+/)[0]); return !!b && (b.includes(f) || n.includes(b)); };
async function probe(url, timeout = 12000) {
  try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout) }); return r.ok ? await r.text() : null; } catch { return null; }
}
// A board also needs at least one job in India: a same-named company abroad (or an empty board) is not theirs.
const IN_INDIA = /india|\bIN\b|bengaluru|bangalore|hyderabad|secunderabad|pune|mumbai|chennai|delhi|gurugram|gurgaon|noida|kolkata|ahmedabad|kochi|visakhapatnam|vizag|vijayawada|guntur|tirupati|amaravati|warangal|coimbatore|jaipur|indore|chandigarh/i;
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };
async function findBoard(name) {
  const { strict, loose } = slugsFor(name);
  const ok = (ats, slug, places) => (places.some((p) => IN_INDIA.test(p || "")) ? { ats, slug } : null);
  for (const s of [...strict, ...loose]) {
    const isStrict = strict.includes(s);
    let t, d, hit;
    if ((d = json(await probe(`https://boards-api.greenhouse.io/v1/boards/${s}`))) && nameMatches(d.name, name)) {
      const jobs = json(await probe(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`))?.jobs || [];
      if ((hit = ok("greenhouse", s, jobs.map((j) => j.location?.name)))) return hit;
    }
    if ((d = json(await probe(`https://apply.workable.com/api/v1/widget/accounts/${s}`))) && nameMatches(d.name, name)
      && (hit = ok("workable", s, (d.jobs || []).map((j) => [j.city, j.state, j.country].join(" "))))) return hit;
    if ((t = await probe(`https://${s}.applytojob.com/apply`, 8000)) && nameMatches((t.match(/<title>([^<]*?)\s*-\s*Career Page/i) || [])[1], name)
      && (hit = ok("jazzhr", s, [...t.matchAll(/fa-map-marker[^>]*><\/i>([^<]*)/g)].map((m) => m[1])))) return hit;
    if ((d = json(await probe(`https://${s}.recruitee.com/api/offers/`)))) {
      const o = d.offers || [];
      if ((o[0] ? nameMatches(o[0].company_name, name) : isStrict) && (hit = ok("recruitee", s, o.map((x) => `${x.location} ${x.country_code}`)))) return hit;
    }
    if (!isStrict) continue;
    if ((d = json(await probe(`https://api.lever.co/v0/postings/${s}?mode=json`))) && Array.isArray(d)
      && (hit = ok("lever", s, d.map((j) => `${j.categories?.location} ${(j.categories?.allLocations || []).join(" ")} ${j.country}`)))) return hit;
    if ((d = json(await probe(`https://api.ashbyhq.com/posting-api/job-board/${s}`)))
      && (hit = ok("ashby", s, (d.jobs || []).map((j) => [j.location, ...(j.secondaryLocations || []).map((x) => x.location)].join(" "))))) return hit;
    if ((t = await probe(`https://${s}.keka.com/careers/`)) && !/Invalid Tenant/i.test(t)) {
      const id = t.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      const jobs = id ? json(await probe(`https://${s}.keka.com/careers/api/embedjobs/default/active/${id[0]}`)) : null;
      if (Array.isArray(jobs) && (hit = ok("keka", s, jobs.flatMap((j) => (j.jobLocations || []).map((l) => `${l.city} ${l.countryName} ${l.countryCode}`))))) return hit;
    }
  }
  return null;
}

// ================= Main =================
// FIND_BOARD="Acme Labs" node scripts/fetch-local.mjs   only looks for that company's job board and prints it
if (process.env.FIND_BOARD) {
  for (const n of process.env.FIND_BOARD.split(",")) console.log(`${n.trim()}:`, JSON.stringify(await findBoard(n.trim())));
  process.exit(0);
}
let prev = { walkins: [], startups: [], rejected: {} };
try { prev = { ...prev, ...JSON.parse(await readFile(OUT_FILE, "utf8")) }; } catch { /* first run */ }
let prevJobs = [];
try { prevJobs = JSON.parse(await readFile(JOBS_FILE, "utf8")).jobs || []; } catch { /* no job list yet */ }

const w = await walkins(Object.fromEntries(prev.walkins.map((x) => [x.id, x])), prevJobs);
const s = await startups({ startups: Object.fromEntries(prev.startups.map((x) => [x.id, x])), rejected: prev.rejected || {} });

let probed = 0;
for (const st of s.list) {
  if (st.board || (st.boardChecked && now - new Date(st.boardChecked) < BOARD_RECHECK_DAYS * DAY)) continue;
  st.board = await findBoard(st.name);
  st.boardChecked = now.toISOString();
  probed++;
}

const kindOrder = (x) => (x.from ? (x.to < today ? 2 : 0) : 1);
w.list.sort((a, b) => kindOrder(a) - kindOrder(b) || (a.from && b.from ? (a.from < today ? today : a.from).localeCompare(b.from < today ? today : b.from) || a.to.localeCompare(b.to) : b.posted.localeCompare(a.posted)));
s.list.sort((a, b) => b.announced.localeCompare(a.announced));
await mkdir(new URL("public/", ROOT), { recursive: true });
await writeFile(OUT_FILE, JSON.stringify({ updated: now.toISOString(), undatedWalkinDays: UNDATED_WALKIN_DAYS, startupKeepDays: STARTUP_KEEP_DAYS,
  sources: { walkins: w.report, startups: s.report }, walkins: w.list, startups: s.list, rejected: s.rejected }));

console.log(`Walk-in drives: ${w.list.length} (${w.list.filter((x) => x.kind === "IT").length} IT, ${w.list.filter((x) => x.kind === "Non-IT").length} non-IT, ${w.list.filter((x) => x.kind === "Job mela").length} job melas) · with dates: ${w.list.filter((x) => x.from).length}`);
console.log(`Funded startups: ${s.list.length} · job boards found: ${s.list.filter((x) => x.board).length} (looked for ${probed} today) · not local: ${Object.keys(s.rejected).length}`);
const bad = [...w.report, ...s.report].filter((r) => !r.ok);
if (bad.length) console.log("Could not read:", bad.map((r) => `${r.name} (${r.error})`).join(", "));
