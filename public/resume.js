// Resume Check: reads a CV in the browser and scores it out of 100 with plain rules, then (optionally) compares it
// with a pasted job description. The checks follow the open-source ResumeSkills checklists (MIT license):
// github.com/Paramchoudhary/ResumeSkills (resume-ats-optimizer, resume-bullet-writer, resume-quantifier,
// resume-formatter, job-description-analyzer). Nothing is uploaded.
import { $, esc, readCV, onCVFile, find, ALL_SKILLS } from "./cv.js";
import { yearsAsked, yearsText } from "./experience.js";

// Strong ways to start a bullet ("Built", "Reduced"…)
const VERBS = new Set(("built developed designed implemented created led launched improved reduced increased optimized optimised " +
  "automated delivered deployed engineered architected analyzed analysed migrated integrated refactored streamlined achieved won " +
  "managed mentored collaborated coordinated researched trained tested debugged resolved published presented organized organised " +
  "initiated established scaled accelerated cut saved boosted enhanced maintained wrote configured modeled modelled visualized " +
  "visualised scraped fine-tuned containerized spearheaded owned drove shipped revamped redesigned conducted evaluated identified " +
  "monitored secured simplified standardized transformed generated programmed coded constructed produced prototyped converted " +
  "authored taught tutored ranked secured earned completed contributed extracted processed cleaned predicted classified " +
  "detected forecasted benchmarked documented planned executed operated supported upgraded rebuilt crafted curated").split(" "));
// Phrases that hide what you did
const WEAK = ["responsible for", "worked on", "helped", "assisted", "involved in", "tasked with", "duties included",
  "participated in", "familiar with", "handled", "was part of", "various"];
const SECTIONS = {
  summary: /^(summary|profile|objective|career objective|about me|professional summary)\b/i,
  education: /^(education|academics?|academic (details|qualifications?|background)|qualifications?)\b/i,
  skills: /^(skills|technical skills|tech(nical)? stack|key skills|core skills|technologies|tools)\b/i,
  experience: /^(experience|work experience|professional experience|internships?|employment|work history)\b/i,
  projects: /^(projects?|academic projects|personal projects|key projects)\b/i,
};
const BULLET = /^[•●▪◦‣∙·\-–—*➢➤►▶✓✔■□○]\s*/;
const MIN_BULLETS = 6; // a fresher CV with 2-3 projects usually has 6+ bullets
const HAS_NUMBER = /\d|%|\b(one|two|three|four|five|ten|hundred|thousand|lakh|crore|million|double[d]?|tripled?|half)\b/i;

function linesOf(text) { return text.split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean); }
const isHeading = (l) => l.length <= 40 && Object.values(SECTIONS).some((re) => re.test(l.replace(/^[^A-Za-z]+/, "")));

// Bullet points: lines that start with a bullet mark (with their wrapped second lines joined back on).
// If the CV has no bullet marks, use the longer lines under Experience / Projects instead.
function bulletsOf(lines) {
  const out = [];
  for (const l of lines) {
    if (BULLET.test(l)) out.push(l.replace(BULLET, ""));
    else if (out.length && /^[a-z(]/.test(l) && !isHeading(l)) out[out.length - 1] += " " + l;
  }
  const marked = out.filter((b) => b.length >= 20);
  if (marked.length >= 3) return marked;
  const found = [];
  let inside = false;
  for (const l of lines) {
    if (isHeading(l)) { const h = l.replace(/^[^A-Za-z]+/, ""); inside = SECTIONS.experience.test(h) || SECTIONS.projects.test(h); continue; }
    if (inside && l.length >= 35 && l.length <= 320 && /[a-z]/.test(l)) found.push(l);
  }
  return found;
}
const firstWord = (b) => (b.match(/[A-Za-z][A-Za-z-]*/) || [""])[0].toLowerCase();
const startsStrong = (b) => VERBS.has(firstWord(b));

function check(text, pages) {
  const lines = linesOf(text);
  const headings = lines.filter(isHeading).map((l) => l.replace(/^[^A-Za-z]+/, ""));
  const has = (k) => headings.some((h) => SECTIONS[k].test(h));
  const words = text.split(/\s+/).filter(Boolean).length;
  const bullets = bulletsOf(lines);
  const strong = bullets.filter(startsStrong), numbered = bullets.filter((b) => HAS_NUMBER.test(b));
  const weak = bullets.filter((b) => WEAK.some((w) => b.toLowerCase().includes(w)));
  const personal = bullets.filter((b) => /(^|[^A-Za-z])(I|my|me)([^A-Za-z]|$)/.test(b));
  const skills = ALL_SKILLS.filter((s) => find(text, s));
  const address = /\b(pin\s?code|pincode|street|road|nagar|colony|layout|apartments?|flat no|house no|h\.?\s?no|d\.?\s?no)\b/i.test(text) && /\b[1-9]\d{2}\s?\d{3}\b/.test(text);
  const scaled = (value, target, max) => Math.round(Math.min(1, value / target) * max);

  const C = [];
  const add = (group, label, points, max, fix, detail = "") => C.push({ group, label, points, max, fix, detail, ok: points >= max });
  // 1. Can a hiring system read it? (45)
  add("basics", "Email address", /[\w.+-]+@[\w-]+\.[\w.]+/.test(text) ? 5 : 0, 5, "Put your email at the top.");
  add("basics", "Phone number", /(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}/.test(text) ? 5 : 0, 5, "Add one phone number at the top.");
  add("basics", "LinkedIn profile", /linkedin/i.test(text) ? 5 : 0, 5, "Add your LinkedIn link (linkedin.com/in/your-name).");
  add("basics", "GitHub or portfolio", /github|gitlab|portfolio|behance|kaggle|leetcode|\b[\w-]+\.(dev|me|io|vercel\.app|netlify\.app)\b/i.test(text) ? 5 : 0, 5, "Add your GitHub or portfolio link, so they can see your work.");
  add("basics", "Education section", has("education") ? 5 : 0, 5, "Add a section titled exactly \"Education\".");
  add("basics", "Skills section", has("skills") ? 5 : 0, 5, "Add a section titled \"Skills\" or \"Technical Skills\".");
  add("basics", "Experience or Projects section", has("experience") || has("projects") ? 5 : 0, 5, "Add \"Projects\" (or \"Experience\" / \"Internships\") with what you built.");
  const goodLength = words >= 250 && words <= 900 && (!pages || pages <= 2);
  add("basics", "Length", goodLength ? 5 : words < 150 ? 0 : 3, 5, pages > 2 ? "Keep it to 1 page (2 at most) for fresher roles." : words < 250 ? "It's quite short. Add projects with what you built and the result." : "It's long. Cut older or less relevant lines; 1 page is best for freshers.",
    `${words} words${pages ? ", " + pages + (pages === 1 ? " page" : " pages") : ""}`);
  add("basics", "No full home address", address ? 0 : 5, 5, "City and state are enough. Remove your street address and PIN code.");
  // 2. Bullet points (40)
  if (bullets.length) {
    // shares are taken out of at least MIN_BULLETS, so one perfect bullet doesn't earn full marks
    const out = (part) => part.length / Math.max(bullets.length, MIN_BULLETS);
    add("bullets", "Enough bullet points", scaled(bullets.length, MIN_BULLETS, 6), 6, `Aim for ${MIN_BULLETS}+ bullets across your projects and internships: 2 to 4 for each one.`, `${bullets.length} found`);
    add("bullets", "Bullets start with a strong action verb", scaled(out(strong), 0.7, 12), 12, "Start each bullet with a verb like Built, Designed, Reduced, Automated, Led.", `${strong.length} of ${bullets.length} bullets`);
    add("bullets", "Bullets show numbers or results", scaled(out(numbered), 0.5, 12), 12, "Add a number to at least half of your bullets: users, %, time saved, accuracy, rank.", `${numbered.length} of ${bullets.length} bullets`);
    add("bullets", "No weak phrases", Math.max(0, 5 - 2 * weak.length), 5, "Replace \"responsible for\", \"worked on\", \"helped\" with what you actually did.", weak.length ? `${weak.length} found` : "");
    add("bullets", "No \"I\" or \"my\" in bullets", personal.length ? 2 : 5, 5, "Drop \"I\" and \"my\": write \"Built…\" not \"I built…\".", personal.length ? `${personal.length} found` : "");
  } else {
    add("bullets", "Bullet points", 0, 40, "Describe your projects and internships as short bullet points (• Built…, • Reduced…), each with a result.");
  }
  // 3. Skills (15)
  add("skills", "Tech skills a hiring system can match", scaled(skills.length, 10, 15), 15, "List the tools you really used (languages, frameworks, databases, cloud) in your Skills section.", `${skills.length} found`);

  const score = C.reduce((t, c) => t + c.points, 0);
  const toFix = bullets.filter((b) => !startsStrong(b) || !HAS_NUMBER.test(b) || WEAK.some((w) => b.toLowerCase().includes(w))).slice(0, 3);
  return { score, checks: C, skills, toFix, bullets: bullets.length };
}

function jobMatch(cv, jd) {
  const wanted = ALL_SKILLS.filter((s) => find(jd, s));
  const have = wanted.filter((s) => find(cv, s));
  return { wanted, have, missing: wanted.filter((s) => !have.includes(s)), pct: wanted.length ? Math.round((have.length / wanted.length) * 100) : null };
}

// ---------- page ----------
let cv = null;
const GROUPS = [["basics", "Can a hiring system read it?"], ["bullets", "Bullet points"], ["skills", "Skills"]];
const verdict = (s) => (s >= 85 ? "Strong" : s >= 65 ? "Good: a few fixes" : "Needs work");

function render() {
  if (!cv) return;
  const r = check(cv.text, cv.pages);
  $("out").innerHTML = `
    <section class="card result">
      <div class="fit"><span class="label">Resume score</span><h3>${verdict(r.score)}</h3><b>${r.score}</b><span class="small">/ 100</span></div>
      <div class="meter"><i style="width:${r.score}%"></i></div>
      ${GROUPS.map(([g, title]) => { const cs = r.checks.filter((c) => c.group === g); return `
        <h4 class="check-h">${title} <span class="small">${cs.reduce((t, c) => t + c.points, 0)} / ${cs.reduce((t, c) => t + c.max, 0)}</span></h4>
        <ul class="checks">${cs.map((c) => `<li class="${c.ok ? "ok" : c.points ? "part" : "bad"}"><span class="mark" aria-hidden="true">${c.ok ? "✓" : c.points ? "!" : "✗"}</span>
          <div><b>${esc(c.label)}</b>${c.detail ? ` <span class="small">· ${esc(c.detail)}</span>` : ""}${c.ok ? "" : `<div class="small">${esc(c.fix)}</div>`}</div></li>`).join("")}</ul>`; }).join("")}
      ${r.skills.length ? `<p class="small" style="margin:14px 0 0">Skills found (${r.skills.length})</p><div class="skills">${r.skills.map((s) => `<span class="skill">${esc(s)}</span>`).join("")}</div>` : ""}
    </section>
    ${r.toFix.length ? `<section class="card result">
      <h3 style="margin:0">Bullets to improve</h3>
      <p class="small" style="margin:6px 0 12px">Use the X-Y-Z formula: <b>did [X], measured by [Y], by doing [Z]</b>. Start with a verb and add a real number. Never make one up: if you don't know it, estimate honestly ("about 200 users").</p>
      ${r.toFix.map((b) => `<div class="fix-row"><div class="small">Now</div><p>${esc(b.length > 220 ? b.slice(0, 220) + "…" : b)}</p>
        <div class="small">Try</div><p class="try">${esc(tryLine(b))}</p></div>`).join("")}
    </section>` : ""}`;
  renderMatch();
}
// A template for rewriting one bullet, built from its own words
// "testing the app" → "Tested the app": a weak phrase followed by an -ing word becomes that word's past tense
const PAST = { building: "built", writing: "wrote", making: "made", running: "ran", leading: "led", setting: "set", getting: "got" };
function pastOf(ing) {
  const w = ing.toLowerCase();
  if (PAST[w]) return PAST[w];
  return w.slice(0, -3) + "ed";   // testing → tested, creating → created, planning → planned
}
function tryLine(b) {
  let verb = startsStrong(b) ? firstWord(b) : "built";
  let rest = b.replace(BULLET, "").replace(/^(i |we )?(was |were )?(responsible for|worked on|helped( to)?|assisted( in| with)?|involved in|participated in|tasked with)\s*/i, "")
    .replace(/^[A-Za-z-]+\s/, startsStrong(b) ? "" : "$&").replace(/\.$/, "");
  const ing = !startsStrong(b) && rest.match(/^([a-z]+ing)\s+/i);
  if (ing) { verb = pastOf(ing[1]); rest = rest.slice(ing[0].length); }
  const what = rest.length > 90 ? rest.slice(0, 90).replace(/\s\S*$/, "") + "…" : rest;
  return `${verb[0].toUpperCase() + verb.slice(1)} ${what.replace(/^[A-Z]/, (c) => c.toLowerCase())}, [result with a number: e.g. used by 200+ students / 40% faster / 95% accuracy].`;
}

function renderMatch() {
  const jd = $("jd").value.trim();
  if (!cv || jd.length < 40) { $("match").innerHTML = jd && !cv ? `<p class="small">Add your CV above to compare.</p>` : ""; return; }
  const m = jobMatch(cv.text, jd), y = yearsAsked(jd);
  const exp = !y ? "" : y.min >= 3
    ? `<p class="exp-warn">This job asks for <b>${yearsText(y)} years</b> of work experience. Freshers rarely get these: put jobs asking 0–2 years first, and apply here only if you match almost every skill.</p>`
    : `<p class="small" style="margin:10px 0 0">Asks for ${yearsText(y)} years of experience${y.min <= 1 ? ": fine for a fresher" : ": internships and solid projects can count"}.</p>`;
  if (m.pct === null) { $("match").innerHTML = exp + `<p class="small">No tech skills found in this job description to compare.</p>`; return; }
  $("match").innerHTML = `<section class="card result">${exp}
    <div class="fit"><span class="label">Job match</span><h3>${m.pct >= 80 ? "Strong match" : m.pct >= 60 ? "Close: add the missing ones you know" : "Big gap"}</h3><b>${m.pct}%</b></div>
    <div class="meter"><i style="width:${m.pct}%"></i></div>
    <p class="small" style="margin:10px 0 0">${m.have.length} of ${m.wanted.length} skills from the job are in your CV. Aim for 80%+.</p>
    ${m.have.length ? `<p class="small" style="margin:12px 0 0">In your CV</p><div class="skills">${m.have.map((s) => `<span class="skill">${esc(s)}</span>`).join("")}</div>` : ""}
    ${m.missing.length ? `<p class="small" style="margin:12px 0 0">Missing: add the ones you really know, using the job's exact words</p><div class="skills">${m.missing.map((s) => `<span class="skill miss">${esc(s)}</span>`).join("")}</div>` : ""}
  </section>`;
}

function aiPrompt() {
  const jd = $("jd").value.trim();
  return `You are an expert resume reviewer for fresher and early-career tech jobs in India. Review my resume below.
1. ATS check: standard section headings, contact details at the top, no tables, columns, images or text in headers/footers.
2. Rewrite every bullet point with the X-Y-Z formula ("Accomplished X, as measured by Y, by doing Z"). Start each with a strong action verb and add a number where it is honest. Never invent facts: where a number is needed, write [your number?] so I can fill it in.
3. ${jd ? "Compare my resume with the job description below: list the missing keywords and where I could add them truthfully." : "Suggest keywords for the roles my resume fits best."}
4. Give an overall score out of 100 and my top 5 fixes, most important first.
(Review steps adapted from the open-source ResumeSkills checklists.)

=== MY RESUME ===
${cv ? cv.text.trim() : "[paste your resume here]"}
${jd ? `\n=== JOB DESCRIPTION ===\n${jd}\n` : ""}`;
}

onCVFile(async (file) => {
  $("out").innerHTML = ""; cv = null;
  $("drop-label").textContent = file.name;
  $("msg").textContent = "Reading your CV…";
  try { cv = await readCV(file); } catch (e) { $("msg").textContent = e.message || "Couldn't read that file."; return; }
  $("msg").textContent = "Done. Your CV stayed on this device.";
  $("ai-box").hidden = false;
  render();
});
let t;
$("jd").addEventListener("input", () => { clearTimeout(t); t = setTimeout(renderMatch, 250); });
$("copy-ai").addEventListener("click", async (e) => {
  const b = e.currentTarget, text = aiPrompt();   // read currentTarget before the await: it is null afterwards
  try { await navigator.clipboard.writeText(text); }
  catch (err) { const a = document.createElement("textarea"); a.value = text; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove(); }
  const old = b.textContent; b.textContent = "Copied. Paste it into Claude or ChatGPT"; setTimeout(() => (b.textContent = old), 2500);
});
