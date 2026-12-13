// DailyApply — open-source collector for opensource.html. Writes public/opensource.json.
//   India:  the hand-picked list in data/opensource.json (add a project: one line).
//   Global: GitHub's own search for popular, active projects that have beginner issues.
// For each project it keeps what it does, its language, stars, last activity, its contributing guide and its newest
// unassigned beginner issues. It uses GitHub's public API. With GITHUB_TOKEN set (the daily workflow sets it) it reads
// everything; without one GitHub allows 60 calls an hour, so it reads what it can and keeps yesterday's data for the rest.
// Run: node scripts/fetch-opensource.mjs
import { readFile, writeFile } from "node:fs/promises";

const ROOT = new URL("../", import.meta.url);
const OUT = new URL("public/opensource.json", ROOT);
const GLOBAL_MAX = 100;          // global projects kept
const ACTIVE_DAYS = 180;         // a project with no code change for this long is left out
const RECHECK_DAYS = 14;         // labels and contributing guide are looked up again after this many days
const ISSUES_KEPT = 3;           // newest beginner issues kept per project
const TOKEN = process.env.GITHUB_TOKEN;
const HEADERS = { "user-agent": "dailyapply-job-feed", accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28",
  ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}) };

// ---------- GitHub API, with a budget so a low rate limit never fails the run ----------
let coreLeft = Infinity, calls = 0;
async function gh(path) {
  const search = path.startsWith("/search/");
  if (!search && coreLeft < 3) return { status: "budget" };
  try {
    const r = await fetch("https://api.github.com" + path, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
    calls++;
    const left = Number(r.headers.get("x-ratelimit-remaining"));
    if (!search && !Number.isNaN(left)) coreLeft = left;
    if (r.status === 403 || r.status === 429) { if (!search) coreLeft = 0; return { status: "budget" }; }
    return { status: r.status, data: r.ok ? await r.json() : null };
  } catch (e) {
    return { status: "error" };
  }
}

// ---------- helpers ----------
const daysAgo = (iso) => (Date.now() - new Date(iso)) / 864e5;
const isoDay = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
const BEGINNER = /good[\s_-]*first|first[\s_-]*timers?|beginner|newcomer|starter|^easy$|(difficulty|level|complexity)[\s:/_-]*(easy|low|beginner)|^d?[\s:/_-]*easy/i;
const JUNK = /awesome|tutorial|course|interview|roadmap|leetcode|cheat-?sheet|free-programming|books?$|public-apis|developer-?roadmap|-?guide$|list$/i;

// "🔥 Open-source Jira alternative • https://x.io • Web | CLI" → "Open-source Jira alternative."
function what(desc) {
  let s = String(desc || "")
    .replace(/<[^>]+>/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/:[a-z0-9_+-]+:/g, "")   // GitHub emoji codes such as :rocket:
    .replace(/\s*[|•·]\s*/g, ". ")
    .replace(/\s+/g, " ").replace(/\s+([.,!?])/g, "$1").trim()
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/(\.\s*)+/g, ". ").replace(/\.\s*$/, ".").trim();
  const first = s.match(/^.{25,170}?[.!?](?=\s|$)/);
  if (first) s = first[0];
  if (s.length > 170) s = s.slice(0, 167).replace(/[\s,;:]+\S*$/, "") + "…";
  return s;
}
const homeOf = (h) => (!h ? null : /^https?:\/\//.test(h) ? h : "https://" + h);

// Facts that come with the repository itself
function base(d, org) {
  const same = d.name.toLowerCase().replace(/[^a-z0-9]/g, "") === String(org).toLowerCase().replace(/[^a-z0-9]/g, "");
  return { repo: d.full_name, name: same ? org : d.name, org, what: what(d.description), lang: d.language || null, stars: d.stargazers_count,
    pushed: d.pushed_at, home: homeOf(d.homepage), topics: (d.topics || []).slice(0, 4), license: d.license?.spdx_id && d.license.spdx_id !== "NOASSERTION" ? d.license.spdx_id : null };
}

// Beginner labels and the contributing guide: looked up every RECHECK_DAYS days, kept from yesterday in between
async function meta(p, prev) {
  if (prev?.checked && daysAgo(prev.checked) < RECHECK_DAYS) return { labels: prev.labels, contributing: prev.contributing, checked: prev.checked };
  const labels = [];
  for (let page = 1; page <= 3; page++) {
    const r = await gh(`/repos/${p.repo}/labels?per_page=100&page=${page}`);
    if (r.status !== 200) return prev ? { labels: prev.labels, contributing: prev.contributing, checked: prev.checked } : null;
    for (const l of r.data) if (BEGINNER.test(l.name) && !/\bnot\b|\bno\b/i.test(l.name)) labels.push(l.name);
    if (r.data.length < 100) break;
  }
  // very large label lists can hide it: always also try GitHub's standard label
  if (!labels.some((l) => /^good first issue$/i.test(l))) labels.push("good first issue");
  // the clearest label first: "good first issue" before "easy"
  labels.sort((a, b) => Number(!/good[\s_-]*first/i.test(a)) - Number(!/good[\s_-]*first/i.test(b)));
  const c = await gh(`/repos/${p.repo}/community/profile`);
  const contributing = c.status === 200 ? c.data?.files?.contributing?.html_url || null : prev?.contributing || null;
  return { labels: labels.slice(0, 3), contributing, checked: new Date().toISOString() };
}

// Newest open beginner issues that nobody is assigned to
async function issues(p, labels, prev) {
  if (!labels?.length) return { gfi: 0, gfiMore: false, issues: [] };
  const seen = new Map();
  for (const label of labels) {
    const r = await gh(`/repos/${p.repo}/issues?labels=${encodeURIComponent(label)}&state=open&sort=created&direction=desc&per_page=50`);
    if (r.status !== 200) return prev ? { gfi: prev.gfi, gfiMore: prev.gfiMore, issues: prev.issues } : { gfi: 0, gfiMore: false, issues: [] };
    // an issue nobody has touched in 6 months is usually forgotten or quietly taken, even when nobody is assigned
    for (const i of r.data) if (!i.pull_request && !i.assignee && !(i.assignees || []).length && daysAgo(i.updated_at) <= ACTIVE_DAYS) seen.set(i.number, i);
  }
  const list = [...seen.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { gfi: list.length, gfiMore: list.length >= 50, issues: list.slice(0, ISSUES_KEPT).map((i) => ({ t: i.title.trim(), url: i.html_url, d: i.created_at, c: i.comments })) };
}

// Runs fn over items, 4 at a time, keeping their order
async function pool(items, fn, size = 4) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}

async function finish(p, prev) {
  const m = await meta(p, prev);
  const labels = m?.labels || [];
  const iss = await issues(p, labels, prev);
  const gfiUrl = labels.length
    ? `https://github.com/${p.repo}/issues?q=${encodeURIComponent(`is:open is:issue no:assignee label:"${labels[0]}"`)}`
    : `https://github.com/${p.repo}/contribute`;
  return { ...p, ...iss, gfiUrl, contributing: m?.contributing || null, labels, checked: m?.checked || null };
}

// ---------- run ----------
const listed = JSON.parse(await readFile(new URL("data/opensource.json", ROOT), "utf8"));
let previous = { india: [], global: [] };
try { previous = JSON.parse(await readFile(OUT, "utf8")); } catch { /* first run */ }
const prevBy = new Map([...previous.india, ...previous.global].map((p) => [p.repo.toLowerCase(), p]));
const report = { india: { listed: listed.length, read: 0, kept: 0 }, global: { ok: false, kept: 0 } };

// India: the hand-picked list
const india = (await pool(listed, async (e) => {
  const prev = prevBy.get(e.repo.toLowerCase());
  const r = await gh(`/repos/${e.repo}`);
  if (r.status === 200) {
    report.india.read++;
    if (r.data.archived || daysAgo(r.data.pushed_at) > ACTIVE_DAYS) { console.log(`  skipped ${e.repo}: ${r.data.archived ? "archived" : "no changes in " + ACTIVE_DAYS + " days"}`); return null; }
    return finish(base(r.data, e.org), prev);
  }
  if (r.status === 404) { console.log(`  skipped ${e.repo}: not found on GitHub (renamed or removed? fix data/opensource.json)`); return null; }
  return prev || null;   // rate limit or network: keep yesterday's card
})).filter(Boolean);

// Global: popular, active projects with more than 5 beginner issues
const indiaRepos = new Set([...listed.map((e) => e.repo.toLowerCase()), ...india.map((p) => p.repo.toLowerCase())]);
const q = `good-first-issues:>5 stars:>2000 pushed:>${isoDay(30)} archived:false fork:false`;
let found = [];
for (let page = 1; page <= 2 && found.length < GLOBAL_MAX; page++) {
  const r = await gh(`/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=100&page=${page}`);
  if (r.status !== 200) break;
  report.global.ok = true;
  found.push(...r.data.items.filter((d) => !indiaRepos.has(d.full_name.toLowerCase()) && !JUNK.test(d.name) && d.language && d.description));
}
let global = [];
if (report.global.ok) {
  global = await pool(found.slice(0, GLOBAL_MAX), (d) => finish(base(d, d.owner.login), prevBy.get(d.full_name.toLowerCase())));
} else {
  global = previous.global;   // search unavailable today: keep yesterday's list
}
report.india.kept = india.length;
report.global.kept = global.length;

const sort = (a, b) => b.gfi - a.gfi || b.stars - a.stars;
await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), activeDays: ACTIVE_DAYS, report, india: india.sort(sort), global: global.sort(sort) }, null, 0) + "\n");
const withIssues = (l) => l.filter((p) => p.gfi > 0).length;
console.log(`Open source · India: ${india.length} projects (${withIssues(india)} with beginner issues) · Global: ${global.length} (${withIssues(global)} with beginner issues)${report.global.ok ? "" : " · GitHub search unavailable, kept yesterday's global list"}`);
console.log(`GitHub API calls: ${calls}${coreLeft !== Infinity ? ` · left this hour: ${coreLeft}` : ""}${TOKEN ? "" : " · no GITHUB_TOKEN, so only 60 calls an hour"}`);
