// Shared by the Role Matcher and Resume Check pages: reads a CV (PDF/DOCX) in the browser and spots skills in it.
// Nothing is uploaded: pdf.js and mammoth.js turn the file into text right here.
import * as pdfjs from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Returns { text, pages }. Lines are kept (a PDF line break becomes "\n"), so headings and bullets can be found.
export async function readCV(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error("That file is over 5 MB. Try a smaller PDF.");
  let text = "", pages = 0;
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    pages = pdf.numPages;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      text += (await page.getTextContent()).items.map((i) => i.str + (i.hasEOL ? "\n" : " ")).join("") + "\n";
    }
  } else if (/\.docx$/i.test(file.name)) {
    if (!window.mammoth) throw new Error("The Word reader didn't load. Check your internet connection.");
    text = (await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  } else throw new Error("Please choose a PDF or a Word (.docx) file.");
  text = text.replace(/[   ]/g, " ");
  if (text.replace(/\s/g, "").length < 80)
    throw new Error("Couldn't find text in this file. If it's a scanned image, export your CV as a text PDF and try again.");
  return { text, pages };
}

// The file picker and drag-and-drop box both pages use (<label id="drop"> with <input id="cv"> inside)
export function onCVFile(handler) {
  $("cv").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) handler(f); });
  const drop = $("drop");
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
  drop.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) handler(f); });
}

// Skills that point to each role type. The first ones are the most important ("learn next" picks from the top).
export const SKILLS = {
  "AI / ML": ["machine learning", "deep learning", "pytorch", "tensorflow", "llm", "nlp", "langchain", "hugging face", "transformers", "computer vision", "scikit-learn", "openai", "rag", "vector database", "keras", "opencv", "generative ai", "prompt engineering", "mlops", "fine-tuning", "neural network", "llamaindex"],
  "Data": ["sql", "python", "pandas", "excel", "power bi", "tableau", "statistics", "numpy", "data analysis", "data visualization", "etl", "spark", "airflow", "dbt", "snowflake", "bigquery", "data warehouse", "looker", "a/b testing", "postgresql", "kafka", "databricks"],
  "Full-stack": ["react", "node.js", "express", "mongodb", "rest api", "javascript", "typescript", "next.js", "postgresql", "mern", "full stack", "docker", "graphql", "redux", "aws", "git", "authentication", "prisma", "firebase", "tailwind"],
  "Web development": ["front end", "html", "css", "javascript", "react", "typescript", "next.js", "tailwind", "responsive design", "vue", "angular", "redux", "webpack", "vite", "figma", "accessibility", "sass", "bootstrap", "jquery", "web performance", "node.js"],
  "Software developer": ["data structures", "algorithms", "java", "c++", "python", "oop", "system design", "git", "linux", "go", "spring boot", "microservices", "unit testing", "sql", "docker", "kubernetes", "aws", "c#", "rust", "design patterns", "leetcode", "multithreading"],
};

// How each skill is spotted in CV text. A skill not listed here matches its own name, with a space or
// hyphen allowed between words ("rest api" also finds "rest-api"). The patterns without the "i" flag are
// case-sensitive on purpose, so everyday words don't count: "I excel at", "go the extra mile", "next steps".
export const rx = (src, flags = "i") => new RegExp(`(?<![A-Za-z0-9+#])(?:${src})(?![A-Za-z0-9+#])`, flags);
const JS = "(?:\\.?\\s?js)?";   // "React", "ReactJS", "React.js", "React. js" (PDFs sometimes split it)
export const PATTERNS = {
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
export const find = (text, skill) => patternsOf(skill).some((re) => re.test(text));
// Other tech skills that often appear in job descriptions. Not tied to a role type: the Resume Check page uses
// them, with the role lists above, to compare a CV with a job description.
export const MORE_SKILLS = ["agile", "scrum", "jira", "ci/cd", "jenkins", "github actions", "azure", "gcp", "terraform", "redis",
  "elasticsearch", "rabbitmq", "flask", "django", "fastapi", ".net", "php", "laravel", "kotlin", "swift", "android", "ios",
  "flutter", "selenium", "cypress", "playwright", "hadoop", "hive", "nosql", "dynamodb", "cassandra", "matlab", "r",
  "shell scripting", "bash", "powershell", "networking", "tcp/ip", "api testing", "postman", "figma", "ui/ux", "sap",
  "power automate", "snowflake", "salesforce", "ansible", "prometheus", "grafana", "nginx", "websockets", "oauth",
  "microsoft excel", "jupyter", "streamlit", "seaborn", "matplotlib", "xgboost", "time series", "mlflow", "kubeflow"];
Object.assign(PATTERNS, {
  "ci/cd": [rx("ci\\s?/\\s?cd|continuous[\\s-](?:integration|delivery|deployment)")],
  "gcp": [rx("gcp|google[\\s-]cloud(?:[\\s-]platform)?")],
  "azure": [rx("azure|microsoft[\\s-]azure")],
  ".net": [/(?<![A-Za-z0-9])(?:\.net|dotnet|asp\.net)(?![A-Za-z0-9])/i],
  "android": [rx("android")],
  "ios": [rx("iOS|IOS", "")],
  "r": [rx("r[\\s-]programming|rstudio|r[\\s-]language")],   // a lone "R" could be someone's initial
  "networking": [rx("computer[\\s-]networks?|networking")],
  "ui/ux": [rx("ui\\s?/\\s?ux|ux\\s?/\\s?ui|user[\\s-]experience")],
  "nosql": [rx("no[\\s-]?sql")],
  "shell scripting": [rx("shell[\\s-]script(?:s|ing)?")],
  "microsoft excel": [rx("(?:ms|microsoft)[\\s-]excel|advanced[\\s-]excel")],
  "time series": [rx("time[\\s-]series")],
  "github actions": [rx("git[\\s-]?hub[\\s-]actions")],
});
// every skill the site knows, once
export const ALL_SKILLS = [...new Set(Object.values(SKILLS).flat().concat(MORE_SKILLS))];
