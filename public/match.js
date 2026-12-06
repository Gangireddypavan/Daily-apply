// Role Matcher: reads a CV (PDF/DOCX) in the browser, counts skills per role type, shows the top 2.
// Nothing is uploaded: pdf.js and mammoth.js turn the file into text right here.
import * as pdfjs from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Skills that point to each role type. The first ones are the most important ("learn next" picks from the top).
const SKILLS = {
  "AI / ML": ["machine learning", "deep learning", "pytorch", "tensorflow", "llm", "nlp", "langchain", "hugging face", "transformers", "computer vision", "scikit-learn", "openai", "rag", "vector database", "keras", "opencv", "generative ai", "prompt engineering", "mlops", "fine-tuning", "neural network", "llamaindex"],
  "Data": ["sql", "python", "pandas", "excel", "power bi", "tableau", "statistics", "numpy", "data analysis", "data visualization", "etl", "spark", "airflow", "dbt", "snowflake", "bigquery", "data warehouse", "looker", "a/b testing", "postgresql", "kafka", "databricks"],
  "Full-stack": ["react", "node.js", "express", "mongodb", "rest api", "javascript", "typescript", "next.js", "postgresql", "mern", "full stack", "docker", "graphql", "redux", "aws", "git", "authentication", "prisma", "firebase", "tailwind"],
  "Web development": ["html", "css", "javascript", "react", "typescript", "next.js", "tailwind", "responsive design", "vue", "angular", "redux", "webpack", "vite", "figma", "accessibility", "sass", "bootstrap", "jquery", "web performance", "node.js"],
  "Software developer": ["data structures", "algorithms", "java", "c++", "python", "oop", "system design", "git", "linux", "go", "spring boot", "microservices", "unit testing", "sql", "docker", "kubernetes", "aws", "c#", "rust", "design patterns", "leetcode", "multithreading"],
};
const TARGET = 14; // skills needed for a 100% fit

function find(text, skill) {
  const s = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\.js$/, "(\\.?js)?").replace(/ /g, "[\\s-]?");
  return new RegExp(`(^|[^a-z0-9+#])${s}($|[^a-z0-9+#])`, "i").test(text);
}

async function readText(file) {
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = "";
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      text += (await page.getTextContent()).items.map((i) => i.str).join(" ") + "\n";
    }
    return text;
  }
  if (/\.docx$/i.test(file.name)) {
    if (!window.mammoth) throw new Error("The Word reader didn't load. Check your internet connection.");
    return (await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  }
  throw new Error("Please choose a PDF or a Word (.docx) file.");
}

async function jobCounts() {
  try { const d = await (await fetch("jobs.json", { cache: "no-cache" })).json(); const c = {}; for (const j of d.jobs) c[j.role] = (c[j.role] || 0) + 1; return c; }
  catch (e) { return {}; }
}

async function run(file) {
  $("out").innerHTML = "";
  if (file.size > 5 * 1024 * 1024) { $("msg").textContent = "That file is over 5 MB. Try a smaller PDF."; return; }
  $("drop-label").textContent = file.name;
  $("msg").textContent = "Reading your CV…";
  let text;
  try { text = await readText(file); } catch (e) { $("msg").textContent = e.message || "Couldn't read that file."; return; }
  if (text.replace(/\s/g, "").length < 80) {
    $("msg").textContent = "Couldn't find text in this file. If it's a scanned image, export your CV as a text PDF and try again.";
    return;
  }
  const scored = Object.entries(SKILLS).map(([role, list]) => {
    const has = list.filter((s) => find(text, s));
    const miss = list.filter((s) => !has.includes(s)).slice(0, 5);
    return { role, has, miss, fit: Math.min(100, Math.round((has.length / TARGET) * 100)) };
  }).sort((a, b) => b.has.length - a.has.length || b.fit - a.fit);
  const top = scored.slice(0, 2);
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
      <p style="margin:16px 0 0"><a class="btn" href="index.html?roles=${encodeURIComponent(r.role)}">See ${counts[r.role] || 0} open ${esc(r.role)} jobs →</a></p>
    </section>`).join("") + `
    <p style="margin-top:16px"><a class="btn-line" style="display:inline-flex;align-items:center;text-decoration:none;color:inherit" href="index.html?roles=${encodeURIComponent(top.map((r) => r.role).join(","))}">Show jobs for both roles</a></p>
    <p class="small">Fit % only counts common skills written in your CV. It's a guide, not a judgement.</p>`;
}

$("cv").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) run(f); });
const drop = $("drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) run(f); });
