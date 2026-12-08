// How much work experience a job asks for, read from its title and description.
// Shared by the daily collector (scripts/fetch-jobs.mjs) and the Resume Check page, so both read years the same way.
// The jobs page (app.js) keeps its own copy of LEVELS and FRESHER_LEVELS: keep the three in step.

export const LEVELS = ["Intern", "Fresher", "1–2 yrs", "3–4 yrs", "5+ yrs", "Not stated"];
export const FRESHER_LEVELS = ["Intern", "Fresher", "1–2 yrs", "Not stated"];   // shown by default

// "3+ years of experience", "2-4 yrs in backend", "minimum 5 years building…", "0–1 year", "4 years with React".
// The number must be followed by "of / in / with", or by a work word soon after, so "founded 10 years ago",
// "a 4-year degree" or "2 years old" don't count.
const NUM = "(\\d{1,2})(?:\\.\\d)?";
const WORK = "experience|exp|experienced|professional|industry|working|work|hands-on|building|developing|development|designing|engineering|programming|coding|software|relevant|related";
const YEARS = new RegExp(
  `(?<!\\d)(?<!\\d\\.)${NUM}\\s*\\+?\\s*(?:(?:-|–|—|to)\\s*${NUM}\\s*\\+?\\s*)?(?:years?|yrs?)(?![a-z])(?:'|’|\\(s\\))?` +
  `(?!\\s*(?:ago|old|of age))(?=\\s*(?:of|in|with)\\b|[^.;\\n]{0,50}?\\b(?:${WORK})\\b)`, "gi");

// The highest minimum asked wins ("5+ years of software, 2+ years of Go" → 5), so a job never looks easier than it is.
export function yearsAsked(text) {
  let best = null;
  for (const m of String(text || "").matchAll(YEARS)) {
    const min = +m[1], max = m[2] != null ? +m[2] : null;
    if (min > 15 || (max !== null && (max < min || max > 20))) continue;   // "20+ years serving customers": company, not job
    if (!best || min > best.min) best = { min, max };
  }
  return best;
}
export const yearsText = (y) => (!y ? "" : y.max !== null ? `${y.min}–${y.max}` : `${y.min}+`);
export const levelOfYears = (y) => (y.min <= 0 ? "Fresher" : y.min <= 2 ? "1–2 yrs" : y.min <= 4 ? "3–4 yrs" : "5+ yrs");

const FRESHER_WORDS = /\b(freshers?|fresh graduates?|new grad(uate)?s?|recent graduates?|campus hir(e|ing)|entry[- ]level|no (prior )?experience (is )?(required|needed)|final[- ]year students?|20(2[4-9]) (batch|pass[- ]?outs?|graduates))\b/i;
const INTERN_TITLE = /\b(intern|internship|trainee|apprentice)\b/i;
const SENIOR_TITLE = /\b(senior|sr\.?|staff|principal|lead|architect|distinguished|III|IV)\b|\b(engineer|developer|sde|scientist|analyst)[\s-]*[3-5]\b/i;
const MID_TITLE = /\b(engineer|developer|sde|scientist|analyst)[\s-]*(II|2)\b|\bIC[\s-]?[2-4]\b|\bintermediate\b/i;
const JUNIOR_TITLE = /\b(junior|jr\.?|entry|graduate|grad|fresher|associate|early career|I|1)\b|SDE[\s-]?1\b/i;

// title: the job title. text: its description, if we have it. hint: a level the job board itself gives, if any.
// Returns { lvl, yrs } where yrs is the years asked as text ("3–6", "2+"), or "" when the description doesn't say.
export function levelOf(title, text = "", hint = "") {
  if (INTERN_TITLE.test(title) || hint === "Intern") return { lvl: "Intern", yrs: "" };
  const y = yearsAsked(text);
  if (y) return { lvl: levelOfYears(y), yrs: yearsText(y) };
  if (SENIOR_TITLE.test(title)) return { lvl: "5+ yrs", yrs: "" };
  if (MID_TITLE.test(title)) return { lvl: "3–4 yrs", yrs: "" };
  if (JUNIOR_TITLE.test(title) || FRESHER_WORDS.test(text) || hint === "Fresher") return { lvl: "Fresher", yrs: "" };
  if (LEVELS.includes(hint)) return { lvl: hint, yrs: "" };
  return { lvl: "Not stated", yrs: "" };
}
