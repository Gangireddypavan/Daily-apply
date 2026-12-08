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
  "Web development": ["front end", "html", "css", "javascript", "react", "typescript", "next.js", "tailwind", "responsive design", "vue", "angular", "redux", "webpack", "vite", "figma", "accessibility", "sass", "bootstrap", "jquery", "web performance", "node.js"],
  "Software developer": ["data structures", "algorithms", "java", "c++", "python", "oop", "system design", "git", "linux", "go", "spring boot", "microservices", "unit testing", "sql", "docker", "kubernetes", "aws", "c#", "rust", "design patterns", "leetcode", "multithreading"],
};

// How each skill is spotted in CV text. A skill not listed here matches its own name, with a space or
// hyphen allowed between words ("rest api" also finds "rest-api"). The patterns without the "i" flag are
// case-sensitive on purpose, so everyday words don't count: "I excel at", "go the extra mile", "next steps".
const rx = (src, flags = "i") => new RegExp(`(?<![A-Za-z0-9+#])(?:${src})(?![A-Za-z0-9+#])`, flags);
const JS = "(?:\\.?\\s?js)?";   // "React", "ReactJS", "React.js", "React. js" (PDFs sometimes split it)
const PATTERNS = {
  // everyday English words: only the capitalised name, or an unmistakable form
  "go": [rx("[Gg]olang"), rx("Go(?![\\s-](?:to|the|beyond|above|ahead|through|live|back|getter)\\b)", "")],
  "express": [rx("express\\.?\\s?js"), rx("Express", "")],
  "excel": [rx("Excel|EXCEL", "")],
  "spark": [rx("py\\s?spark|apache spark"), rx("Spark|SPARK", "")],
  "rag": [rx("RAG", ""), rx("retrieval[\\s-]augmented")],
  "rust": [rx("Rust|RUST", "")],
  "next.js": [rx("next\\.?\\s?js")],
  "machine learning": [rx("machine[\\s-]?learning"), rx("ML", "")],
  // other spellings of the same skill
  "react": [rx("react" + JS + "|react[\\s-]?native")],
  "node.js": [rx("node" + JS)],
  "vue": [rx("vue" + JS)],
  "angular": [rx("angular" + JS)],
  "javascript": [rx("java[\\s-]?script|es6|ecmascript")],
  "java": [rx("java(?![\\s-]?script)")],
  "typescript": [rx("type[\\s-]?script")],
  "rest api": [rx("rest(?:ful)?[\\s-]?(?:apis?|services?|web[\\s-]?services?)|restful")],
  "mongodb": [rx("mongo(?:[\\s-]?db)?|mongoose")],
  "postgresql": [rx("postgres(?:ql)?")],
  "sql": [rx("sql|my[\\s-]?sql|ms[\\s-]?sql|sql[\\s-]?server|sqlite|pl/sql")],
  "aws": [rx("aws|amazon[\\s-]web[\\s-]services")],
  "git": [rx("git|git[\\s-]?hub|git[\\s-]?lab")],
  "authentication": [rx("authentication|authori[sz]ation|auth|jwt|oauth\\s?2?(?:\\.0)?")],
  "graphql": [rx("graph[\\s-]?ql")],
  "tailwind": [rx("tailwind(?:[\\s-]?css)?")],
  "sass": [rx("sass|scss")],
  "html": [rx("html5?")],
  "css": [rx("css3?")],
  "front end": [rx("front[\\s-]?end")],
  "full stack": [rx("full[\\s-]?stack")],
  "responsive design": [rx("responsive[\\s-](?:web[\\s-])?(?:design|ui|layouts?|websites?|web[\\s-]?apps?|pages?)|mobile[\\s-]first")],
  "accessibility": [rx("accessibility|a11y|wcag")],
  "web performance": [rx("web[\\s-]?performance|core[\\s-]web[\\s-]vitals|lighthouse")],
  "data structures": [rx("data[\\s-]?structures?|dsa")],
  "oop": [rx("oops?|object[\\s-]oriented(?:[\\s-]programming)?")],
  "c++": [rx("c\\+\\+|cpp")],
  "c#": [rx("c#|c[\\s-]sharp")],
  "unit testing": [rx("unit[\\s-]?test(?:s|ing)?|jest|junit|pytest|mocha")],
  "spring boot": [rx("spring[\\s-]?boot")],
  "microservices": [rx("micro[\\s-]?services?")],
  "kubernetes": [rx("kubernetes|k8s")],
  "design patterns": [rx("design[\\s-]patterns?")],
  "multithreading": [rx("multi[\\s-]?threading|multi[\\s-]?threaded|concurrency")],
  "llm": [rx("llms?|large[\\s-]language[\\s-]models?")],
  "nlp": [rx("nlp|natural[\\s-]language[\\s-]processing")],
  "deep learning": [rx("deep[\\s-]?learning")],
  "neural network": [rx("neural[\\s-]?networks?|cnns?|rnns?|lstms?")],
  "fine-tuning": [rx("fine[\\s-]?tun(?:e|ed|ing)|lora|peft")],
  "prompt engineering": [rx("prompt[\\s-]?engineer(?:ing)?|prompting")],
  "hugging face": [rx("hugging[\\s-]?face")],
  "scikit-learn": [rx("scikit[\\s-]?learn|sklearn")],
  "vector database": [rx("vector[\\s-]?(?:databases?|dbs?|stores?|search)|pinecone|faiss|chroma(?:db)?|weaviate|qdrant|pgvector")],
  "generative ai": [rx("generative[\\s-]?ai|gen[\\s-]?ai")],
  "openai": [rx("open[\\s-]?ai|chat[\\s-]?gpt|gpt[\\s-]?[3-5](?:\\.5)?(?:o)?")],
  "pytorch": [rx("py[\\s-]?torch")],
  "tensorflow": [rx("tensor[\\s-]?flow")],
  "langchain": [rx("lang[\\s-]?chain|lang[\\s-]?graph")],
  "llamaindex": [rx("llama[\\s-]?index")],
  "opencv": [rx("open[\\s-]?cv")],
  "power bi": [rx("power[\\s-]?bi")],
  "bigquery": [rx("big[\\s-]?query")],
  "data analysis": [rx("data[\\s-]analy(?:sis|tics|[sz]ing)")],
  "data visualization": [rx("data[\\s-]visuali[sz](?:ation|ing)")],
  "data warehouse": [rx("data[\\s-]?ware[\\s-]?hous(?:e|es|ing)")],
  "statistics": [rx("statistics|statistical")],
  "a/b testing": [rx("a/b[\\s-]?test(?:s|ing)?")],
};
const patternsOf = (skill) => PATTERNS[skill] ||
  (PATTERNS[skill] = [rx(skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]?"))]);
const find = (text, skill) => patternsOf(skill).some((re) => re.test(text));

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

// Counts what the jobs page will really show when it opens from here: its "New" tab with default filters,
// which hide Senior jobs and jobs you already saved, applied to or skipped. Senior ones are counted apart.
async function jobCounts() {
  let status = {};
  try { status = JSON.parse(localStorage.getItem("da-status")) || {}; } catch (e) {}
  try {
    const d = await (await fetch("jobs.json", { cache: "no-cache" })).json(), c = {};
    for (const j of d.jobs) {
      if (status[j.id]) continue;
      const n = (c[j.role] = c[j.role] || { open: 0, senior: 0 });
      if (j.lvl === "Senior") n.senior++; else n.open++;
    }
    return c;
  } catch (e) { return {}; }
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function jobsLink(r, n) {
  const { open, senior } = n || { open: 0, senior: 0 };
  const role = encodeURIComponent(r.role), name = esc(r.role);
  if (!open && senior) return `<a class="btn" href="index.html?roles=${role}&levels=all">See ${plural(senior, "senior " + name + " job")} →</a>
    <span class="small" style="display:block;margin-top:8px">No fresher-level ${name} openings right now.</span>`;
  return `<a class="btn" href="index.html?roles=${role}">See ${plural(open, "open " + name + " job")} →</a>` +
    (senior ? `<span class="small" style="display:block;margin-top:8px">Plus ${plural(senior, "senior job")}, hidden by default. You can show them on the jobs page.</span>` : "");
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
  const top = score(text.replace(/[   ]/g, " ")).slice(0, 2);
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

$("cv").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) run(f); });
const drop = $("drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) run(f); });
