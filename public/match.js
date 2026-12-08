// Role Matcher: reads a CV (PDF/DOCX) in the browser, counts skills per role type, shows the top 2.
// Reading the file and spotting skills live in cv.js, shared with the Resume Check page.
import { $, esc, readCV, onCVFile, SKILLS, find } from "./cv.js";
import { FRESHER_LEVELS } from "./experience.js";


// A skill listed under several role types (React is both Full-stack and Web development) says less about
// which one fits, so it is shared out: it counts 1/n toward each of the n roles that list it.
const LISTED = {};
for (const list of Object.values(SKILLS)) for (const s of list) LISTED[s] = (LISTED[s] || 0) + 1;
const TARGET = 10; // weighted skill score for a 100% fit

function score(text) {
  return Object.entries(SKILLS).map(([role, list]) => {
    const has = list.filter((s) => find(text, s));
    const weight = has.reduce((t, s) => t + 1 / LISTED[s], 0);
    const miss = list.filter((s) => !has.includes(s)).slice(0, 5);   // lists start with the most important
    return { role, has, miss, weight, fit: Math.min(100, Math.round((weight / TARGET) * 100)) };
  }).sort((a, b) => b.weight - a.weight || b.has.length - a.has.length);
}


// Counts what the jobs page will really show when it opens from here: its "New" tab with default filters,
// which hide jobs asking 3+ years and jobs you already saved, applied to or skipped. The 3+ years ones are counted apart.
async function jobCounts() {
  let status = {};
  try { status = JSON.parse(localStorage.getItem("da-status")) || {}; } catch (e) {}
  try {
    const d = await (await fetch("jobs.json", { cache: "no-cache" })).json(), c = {};
    for (const j of d.jobs) {
      if (status[j.id]) continue;
      const n = (c[j.role] = c[j.role] || { open: 0, senior: 0 });
      if (FRESHER_LEVELS.includes(j.lvl)) n.open++; else n.senior++;
    }
    return c;
  } catch (e) { return {}; }
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function jobsLink(r, n) {
  const { open, senior } = n || { open: 0, senior: 0 };
  const role = encodeURIComponent(r.role), name = esc(r.role);
  if (!open && senior) return `<a class="btn" href="index.html?roles=${role}&levels=all">See ${plural(senior, name + " job")} asking 3+ years →</a>
    <span class="small" style="display:block;margin-top:8px">No fresher-level ${name} openings right now.</span>`;
  return `<a class="btn" href="index.html?roles=${role}">See ${plural(open, "open " + name + " job")} →</a>` +
    (senior ? `<span class="small" style="display:block;margin-top:8px">Plus ${plural(senior, "job")} asking 3+ years, hidden by default. You can show them on the jobs page.</span>` : "");
}

async function run(file) {
  $("out").innerHTML = "";
  $("drop-label").textContent = file.name;
  $("msg").textContent = "Reading your CV…";
  let text;
  try { ({ text } = await readCV(file)); } catch (e) { $("msg").textContent = e.message || "Couldn't read that file."; return; }
  const top = score(text).slice(0, 2);
  const counts = await jobCounts();
  $("msg").textContent = "Done. Your CV stayed on this device.";
  $("out").innerHTML = top.map((r, i) => `
    <section class="card result">
      <div class="fit"><span class="label">#${i + 1}</span><h3>${esc(r.role)}</h3><b>${r.fit}%</b><span class="small">fit</span></div>
      <div class="meter"><i style="width:${r.fit}%"></i></div>
      <p class="small" style="margin:14px 0 0">Skills found in your CV (${r.has.length})</p>
      <div class="skills">${r.has.length ? r.has.map((s) => `<span class="skill">${esc(s)}</span>`).join("") : `<span class="small">None of the usual ones yet.</span>`}</div>
      <p class="small" style="margin:12px 0 0">Learn next</p>
      <div class="skills">${r.miss.map((s) => `<span class="skill miss">${esc(s)}</span>`).join("")}</div>
      <p style="margin:16px 0 0">${jobsLink(r, counts[r.role])}</p>
    </section>`).join("") + `
    <p style="margin-top:16px"><a class="btn-line" style="display:inline-flex;align-items:center;text-decoration:none;color:inherit" href="index.html?roles=${encodeURIComponent(top.map((r) => r.role).join(","))}">Show jobs for both roles</a></p>
    <p class="small">Fit % only counts common skills written in your CV. Skills that fit several roles (like React or Python) count less toward each one. It's a guide, not a judgement.</p>`;
}

onCVFile(run);
