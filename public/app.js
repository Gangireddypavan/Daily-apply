// DailyApply — Today's jobs page.
// Loads jobs.json (written each morning by scripts/fetch-jobs.mjs) and keeps your
// Saved / Applied / Skipped lists, filters and Apply kit in this browser's localStorage.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  const ROLES = ["AI / ML", "Full-stack", "Web development", "Data", "Software developer"];
  const REGIONS = [["india", "India"], ["remote-india", "Remote (India)"], ["remote-global", "Remote (Global)"]];
  // Same lists as experience.js (the collector sets each job's level with it): keep them in step.
  const LEVELS = ["Intern", "Fresher", "1–2 yrs", "3–4 yrs", "5+ yrs", "Not stated"];
  const FRESHER_LEVELS = ["Intern", "Fresher", "1–2 yrs", "Not stated"];
  const AGES = [[1, "24h"], [3, "3d"], [7, "7d"], [30, "30d"], [0, "All"]];
  const PAGE = 40;
  // Default = fresher / 0–2 yrs: interns, freshers, 1–2 yrs, and jobs that don't say. Jobs asking 3+ years are off.
  const DEFAULT_FILTERS = { roles: ROLES.slice(), regions: REGIONS.map((r) => r[0]), city: "", levels: FRESHER_LEVELS.slice(), age: 0, startups: false };
  const DEFAULT_KIT = {
    name: "", email: "", phone: "", linkedin: "", github: "", portfolio: "",
    intro: "Hi, I'm [Your name], a developer who builds with React, Node.js and Python. I'd love to join [Company] as a [Role]. My recent work: [portfolio link].",
  };
  const KIT_FIELDS = [["name", "Name"], ["email", "Email"], ["phone", "Phone"], ["linkedin", "LinkedIn"], ["github", "GitHub"], ["portfolio", "Portfolio"]];

  // Same city names the collector uses (scripts/fetch-jobs.mjs)
  const CITIES = ["Bengaluru", "Hyderabad", "Pune", "Mumbai", "Chennai", "Gurugram", "Noida", "Delhi NCR", "Ahmedabad", "Kolkata", "Jaipur",
    "Kochi", "Thiruvananthapuram", "Coimbatore", "Mysuru", "Mangaluru", "Chandigarh", "Indore", "Bhopal", "Bhubaneswar", "Nagpur",
    "Visakhapatnam", "Vijayawada", "Lucknow", "Vadodara", "Surat", "Goa", "Dehradun", "Nashik", "Madurai", "Patna", "Ranchi",
    "Guwahati", "Raipur", "Kanpur", "Varanasi", "Udaipur", "Hubballi"];

  // ---------- "Search other job sites" links (Naukri, Foundit, Wellfound, Internshala, LinkedIn) ----------
  // These sites don't offer a free job feed and don't allow automated copying, so we link to their own search pages.
  const ROLE_SEARCH = {
    "AI / ML": { kw: "machine learning engineer", naukri: "machine-learning-engineer", wf: "machine-learning-engineer", is: "machine-learning" },
    "Full-stack": { kw: "full stack developer", naukri: "full-stack-developer", wf: "full-stack-engineer", is: "full-stack-development" },
    "Web development": { kw: "web developer", naukri: "web-developer", wf: "frontend-engineer", is: "web-development" },
    "Data": { kw: "data analyst", naukri: "data-analyst", wf: "data-analyst", is: "data-science" },
    "Software developer": { kw: "software engineer", naukri: "software-engineer", wf: "software-engineer", is: "software-development" },
  };
  const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  const NAUKRI_CITY = { Bengaluru: "bangalore", Gurugram: "gurgaon", "Delhi NCR": "delhi-ncr", Mysuru: "mysore", Mangaluru: "mangalore", Hubballi: "hubli" };
  const INTERNSHALA_CITY = { Bengaluru: "bangalore", Gurugram: "gurgaon", "Delhi NCR": "delhi", Mysuru: "mysore", Mangaluru: "mangalore", Hubballi: "hubli" };
  const FOUNDIT_CITY = { Bengaluru: "Bangalore", Gurugram: "Gurgaon", "Delhi NCR": "Delhi", Mysuru: "Mysore", Mangaluru: "Mangalore" };
  const WELLFOUND_CITY = { Bengaluru: "bangalore", Hyderabad: "hyderabad", Gurugram: "gurgaon", Noida: "noida", "Delhi NCR": "new-delhi", Pune: "pune",
    Mumbai: "mumbai", Kochi: "kochi", Ahmedabad: "ahmedabad", Jaipur: "jaipur", Coimbatore: "coimbatore", Indore: "indore",
    Chandigarh: "chandigarh", Thiruvananthapuram: "thiruvananthapuram", Bhubaneswar: "bhubaneswar" };

  function siteLinks(role, where, fresher) {
    const r = ROLE_SEARCH[role] || ROLE_SEARCH["Software developer"];
    const q = encodeURIComponent;
    const remote = where === "remote", city = remote || where === "india" ? "" : where;
    const nk = city ? `https://www.naukri.com/${r.naukri}-jobs-in-${NAUKRI_CITY[city] || slug(city)}` : `https://www.naukri.com/${r.naukri}-jobs`;
    const nkq = [fresher ? "experience=0" : "", remote ? "wfhType=2" : ""].filter(Boolean).join("&");
    const fd = `https://www.foundit.in/srp/results?query=${q(r.kw)}&locations=${q(remote ? "Remote" : city ? FOUNDIT_CITY[city] || city : "India")}${fresher ? "&experienceRanges=0~2" : ""}`;
    const wf = remote ? `https://wellfound.com/role/r/${r.wf}` : `https://wellfound.com/role/l/${r.wf}/${(city && WELLFOUND_CITY[city]) || "india"}`;
    const isCity = INTERNSHALA_CITY[city] || slug(city);
    const isJobs = remote ? `https://internshala.com/jobs/${r.is}-jobs-in-work-from-home/` : city ? `https://internshala.com/jobs/${r.is}-jobs-in-${isCity}/` : `https://internshala.com/jobs/${r.is}-jobs/`;
    const isIntern = remote ? `https://internshala.com/internships/work-from-home-${r.is}-internships/` : city ? `https://internshala.com/internships/${r.is}-internship-in-${isCity}/` : `https://internshala.com/internships/${r.is}-internship/`;
    const li = `https://www.linkedin.com/jobs/search/?keywords=${q(r.kw)}&location=${q(city ? city + ", India" : "India")}${remote ? "&f_WT=2" : ""}${fresher ? "&f_E=1%2C2" : ""}&f_TPR=r604800`;
    return [
      ["Naukri", nk + (nkq ? "?" + nkq : ""), "jobs"],
      ["Foundit", fd, "jobs"],
      ["Wellfound", wf, city && !WELLFOUND_CITY[city] ? "all India" : "startups"],
      ["Internshala", isJobs, "jobs"],
      ["Internshala", isIntern, "internships"],
      ["LinkedIn", li, "last 7 days"],
    ];
  }

  let feed = [];                                // jobs from jobs.json
  let closed = {};                              // { jobId: ISO date } jobs the company took down (from jobs.json)
  let maxAgeDays = 90;
  let large = new Set();                        // names of large companies (public or ~3,000+ people), from jobs.json
  let ycBatch = new Map();                      // YC startup name → its batch ("Summer 2025"), from jobs.json
  let manual = load("da-manual", []);           // jobs you added yourself (from Naukri, Internshala…)
  let jobs = [];                                // feed + manual
  const mergeJobs = () => { jobs = manual.concat(feed); };
  let status = load("da-status", {});           // { jobId: { s: "applied"|"saved"|"skipped", at: ISO, job: {t,c,url,place} } }
  let filters = Object.assign(JSON.parse(JSON.stringify(DEFAULT_FILTERS)), load("da-filters", {}));
  // saved before levels were read from descriptions ("Junior", "Mid / not stated", "Senior"): start from the defaults
  if (!Array.isArray(filters.levels) || filters.levels.some((l) => !LEVELS.includes(l))) filters.levels = FRESHER_LEVELS.slice();
  let kit = Object.assign({}, DEFAULT_KIT, load("da-kit", {}));
  let goal = load("da-goal", 10);
  let tab = "new", query = "", shown = PAGE, editingKit = false;

  // Role Matcher links here with ?roles=Data,AI%20%2F%20ML (and &levels=all when only senior jobs exist).
  // It starts from the default filters, not your saved ones, so the page shows the number the link promised.
  const qs = new URLSearchParams(location.search);
  let fromMatcher = null;
  if (qs.get("roles")) {
    const r = qs.get("roles").split(",").filter((x) => ROLES.includes(x));
    if (r.length) {
      filters = JSON.parse(JSON.stringify(DEFAULT_FILTERS));
      filters.roles = r;
      if (qs.get("levels") === "all") filters.levels = LEVELS.slice();
      fromMatcher = r;
    }
  }
  function leaveMatcher() { fromMatcher = null; history.replaceState(null, "", location.pathname); }

  // ---------- helpers ----------
  const dateOf = (j) => new Date(j.posted || j.seen);
  const ageDays = (j) => (Date.now() - dateOf(j)) / 864e5;
  function ago(j) {
    const h = (Date.now() - dateOf(j)) / 36e5;
    if (h < 1) return "just now";
    if (h < 24) return Math.round(h) + "h ago";
    const d = Math.round(h / 24);
    return d === 1 ? "yesterday" : d < 30 ? d + " days ago" : Math.round(d / 30) + " mo ago";
  }
  // "Asks 3–6 yrs" when the description says, else the level the title suggests
  const levelTag = (j) => (j.manual ? j.lvl : j.yrs ? `Asks ${j.yrs} yrs` : j.lvl === "Not stated" ? "Years not stated" : j.lvl);
  const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const startOfWeek = () => { const d = startOfDay(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
  const appliedSince = (t) => Object.values(status).filter((x) => x.s === "applied" && new Date(x.at) >= t).length;

  function setStatus(id, s) {
    if (!s) delete status[id];
    else {
      const j = jobs.find((x) => x.id === id) || (status[id] && status[id].job) || {};
      status[id] = { s, at: new Date().toISOString(), job: { t: j.t, c: j.c, url: j.url, place: j.place } };
    }
    save("da-status", status);
    render();
  }

  function passesFilters(j, anyLevel = false) {   // anyLevel: ignore the Experience filter (call it directly, not via .filter())
    if (j.manual) return !query || (j.t + " " + j.c).toLowerCase().includes(query);   // your own jobs always show
    if (!filters.roles.includes(j.role)) return false;
    if (!filters.regions.includes(j.region)) return false;
    if (filters.city && j.city !== filters.city) return false;
    if (anyLevel !== true && !filters.levels.includes(j.lvl)) return false;
    if (filters.age && ageDays(j) > filters.age) return false;
    if (filters.startups && large.has(j.c)) return false;
    if (query) {
      const hay = (j.t + " " + j.c + " " + j.place + " " + j.role).toLowerCase();
      if (!query.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  // ---------- filters UI ----------
  function renderFilters() {
    const base = jobs.filter((j) => !status[j.id] || tab !== "new");
    const allOn = ROLES.every((r) => filters.roles.includes(r));
    $("f-roles").innerHTML = `<label class="check"><input type="checkbox" data-all-roles="1" aria-label="All role types" ${allOn ? "checked" : ""}><span><b>All</b></span><span class="count">${base.filter((j) => ROLES.includes(j.role)).length}</span></label>` + ROLES.map((r) => `<label class="check"><input type="checkbox" data-role="${esc(r)}" aria-label="${esc(r)}" ${filters.roles.includes(r) ? "checked" : ""}><span>${esc(r)}</span><span class="count">${base.filter((j) => j.role === r).length}</span></label>`).join("");
    $("f-region").innerHTML = REGIONS.map(([k, v]) => `<button type="button" class="chip" data-region="${k}" aria-pressed="${filters.regions.includes(k)}">${v}</button>`).join("");
    const perCity = {}; feed.forEach((j) => { if (j.city) perCity[j.city] = (perCity[j.city] || 0) + 1; });
    const cities = CITIES.slice().sort((a, b) => (perCity[b] || 0) - (perCity[a] || 0) || a.localeCompare(b));
    $("f-city").innerHTML = `<option value="">Any city</option>` + cities.map((c) => `<option value="${esc(c)}" ${c === filters.city ? "selected" : ""}>${esc(c)} (${perCity[c] || 0})</option>`).join("");
    $("f-level").innerHTML = LEVELS.map((l) => `<button type="button" class="opt" data-level="${esc(l)}" aria-pressed="${filters.levels.includes(l)}">${esc(l)}</button>`).join("");
    $("f-kind").innerHTML = [["0", "All companies"], ["1", "Startups only"]].map(([v, l]) => `<button type="button" data-startups="${v}" aria-pressed="${filters.startups === (v === "1")}">${l}</button>`).join("");
    $("f-age").innerHTML = AGES.map(([d, l]) => `<button type="button" data-age="${d}" aria-pressed="${filters.age === d}">${l}</button>`).join("");
    renderSites();
  }

  // ---------- other job sites panel ----------
  function renderSites() {
    const sel = $("x-role");
    const role = sel.value && ROLE_SEARCH[sel.value] ? sel.value : (filters.roles[0] || "Software developer");
    sel.innerHTML = ROLES.map((r) => `<option ${r === role ? "selected" : ""}>${esc(r)}</option>`).join("");
    const onlyRemote = filters.regions.length && filters.regions.every((r) => r !== "india");
    const where = filters.city || (onlyRemote ? "remote" : "india");
    const fresher = filters.levels.every((l) => FRESHER_LEVELS.includes(l));
    $("x-where").textContent = `Searching: ${role} · ${where === "remote" ? "work from home" : where === "india" ? "all India" : where}${fresher ? " · fresher / 0–2 yrs" : ""}. Change it with the filters on the left.`;
    $("x-links").innerHTML = siteLinks(role, where, fresher).map(([n, u, s]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${n} <small>${s} ↗</small></a>`).join("");
  }
  $("x-role").addEventListener("change", renderSites);

  // ---------- "Add a job I found" ----------
  let addOpen = false;
  function renderAdd() {
    if (!addOpen) { $("add-box").innerHTML = ""; return; }
    $("add-box").innerHTML = `<form class="card add-form" id="add-form">
      <div class="full"><label for="a-url">Job link</label><input class="input" id="a-url" name="url" type="url" required placeholder="https://www.naukri.com/job-listings-…"></div>
      <div><label for="a-t">Job title</label><input class="input" id="a-t" name="t" required placeholder="Frontend Developer"></div>
      <div><label for="a-c">Company</label><input class="input" id="a-c" name="c" required placeholder="Company name"></div>
      <div><label for="a-place">City or "Remote"</label><input class="input" id="a-place" name="place" list="a-cities" placeholder="Bengaluru"><datalist id="a-cities">${CITIES.concat("Remote").map((c) => `<option value="${esc(c)}">`).join("")}</datalist></div>
      <div><label for="a-role">Role type</label><select id="a-role" name="role">${ROLES.map((r) => `<option>${esc(r)}</option>`).join("")}</select></div>
      <div><label for="a-src">Found on</label><select id="a-src" name="src">${["Naukri", "Internshala", "Wellfound", "Foundit", "LinkedIn", "Company website", "Referral", "Other"].map((s) => `<option>${s}</option>`).join("")}</select></div>
      <div><label for="a-st">Status</label><select id="a-st" name="st"><option value="applied">I applied</option><option value="saved">Save for later</option></select></div>
      <div class="acts-row"><button class="btn" type="submit">Add job</button><button class="btn-line" type="button" id="add-cancel">Cancel</button></div>
    </form>`;
    $("a-url").focus();
  }
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "add-form") return;
    e.preventDefault();
    const fd = new FormData(e.target), now = new Date().toISOString();
    const place = String(fd.get("place") || "").trim() || "India";
    const j = {
      id: "m" + Date.now().toString(36), manual: true, t: String(fd.get("t")).trim(), c: String(fd.get("c")).trim(),
      url: String(fd.get("url")).trim(), place, city: CITIES.includes(place) ? place : "",
      region: /remote|work from home/i.test(place) ? "remote-india" : "india",
      role: String(fd.get("role")), lvl: "Added by you", src: String(fd.get("src")), posted: now, seen: now,
    };
    manual.unshift(j); save("da-manual", manual); mergeJobs();
    addOpen = false; renderAdd();
    tab = fd.get("st") === "saved" ? "saved" : "applied";
    setStatus(j.id, fd.get("st") === "saved" ? "saved" : "applied");
    renderFilters(); render();
  });
  function deleteManual(id) {
    manual = manual.filter((j) => j.id !== id); save("da-manual", manual);
    delete status[id]; save("da-status", status);
    mergeJobs(); render();
  }
  const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : arr.concat(v));
  function changed() { save("da-filters", { regions: filters.regions, city: filters.city, levels: filters.levels, age: filters.age, roles: filters.roles, startups: filters.startups }); shown = PAGE; renderFilters(); render(); }

  document.addEventListener("change", (e) => {
    if (e.target.dataset.allRoles) { leaveMatcher(); filters.roles = e.target.checked ? ROLES.slice() : []; changed(); }
    if (e.target.dataset.role) { leaveMatcher(); filters.roles = toggle(filters.roles, e.target.dataset.role); changed(); }
    if (e.target.id === "f-city") { filters.city = e.target.value; changed(); }
  });

  // ---------- main list ----------
  function card(j) {
    const st = status[j.id] && status[j.id].s;
    const fresh = ageDays(j) < 2;
    const left = !st ? `
      <button type="button" class="icon-btn" data-act="skipped" data-id="${j.id}" aria-label="Skip ${esc(j.t)}" title="Skip"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A505C" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <button type="button" class="icon-btn" data-act="saved" data-id="${j.id}" aria-label="Save ${esc(j.t)} for later" title="Save for later"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A505C" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg></button>` : "";
    const mid = st === "applied"
      ? `<span class="done"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#15803D" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>Applied ${esc(new Date(status[j.id].at).toLocaleDateString())}</span>`
      : j.closedAt ? `<span class="closed-note">Applications closed</span>`
      : `<button type="button" class="btn-line" data-act="applied" data-id="${j.id}">Mark applied</button>
         <a class="btn" href="${esc(j.url)}" target="_blank" rel="noopener" data-open="${j.id}">Apply <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></a>`;
    const undo = j.manual ? `<button type="button" class="btn-line" data-del="${j.id}" style="font-size:13px;color:#4A505C">Delete</button>`
      : st ? `<button type="button" class="btn-line" data-act="" data-id="${j.id}" style="font-size:13px;color:#4A505C">${j.gone ? "Remove" : "Undo"}</button>` : "";
    // a saved/applied job that is no longer in today's list: closed by the company, or just older than the list keeps
    const tags = j.gone
      ? (j.closedAt ? `<span class="tag closed">Closed by the company ${esc(new Date(j.closedAt).toLocaleDateString())}</span>`
        : `<span class="tag">No longer in today's list (may be older than ${maxAgeDays} days)</span>`) + `<span class="tag">${st === "applied" ? "applied" : "saved"} ${ago(j)}</span>`
      : (ycBatch.has(j.c) ? `<span class="tag today" title="A Y Combinator startup">YC ${esc(ycBatch.get(j.c))}</span>` : "") + `<span class="tag role">${esc(j.role)}</span><span class="tag ${j.manual ? "mine" : FRESHER_LEVELS.includes(j.lvl) ? "" : "exp"}">${esc(levelTag(j))}</span><span class="tag">${j.manual ? "added " + ago(j) : ago(j)} · via ${esc(j.src)}</span>`;
    return `<article class="card job">
      <div class="av" aria-hidden="true">${esc((j.c || "?").charAt(0).toUpperCase())}</div>
      <div class="job-main">
        <h3>${esc(j.t)}</h3>${fresh ? `<span class="new">NEW</span>` : ""}
        <div class="sub">${esc(j.c)} · ${esc(j.place)}</div>
        <div class="tags">${tags}</div>
      </div>
      <div class="acts">${left}${mid}${undo}</div>
    </article>`;
  }

  function render() {
    const visible = jobs.filter((j) => passesFilters(j));
    const inTab = (j) => (tab === "new" ? !status[j.id] : status[j.id] && status[j.id].s === tab);
    const count = (t) => visible.filter((j) => (t === "new" ? !status[j.id] : status[j.id] && status[j.id].s === t)).length;
    $("tabs").innerHTML = [["new", "New"], ["saved", "Saved"], ["applied", "Applied"], ["skipped", "Skipped"]]
      .map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${l} <span>${count(k)}</span></button>`).join("");

    const list = visible.filter(inTab);
    renderNotice();
    // jobs you saved/applied that are no longer in jobs.json: still list them, marked closed when the company took them down
    const gone = tab === "new" ? [] : goneJobs(tab);
    const all = list.concat(gone);

    $("list").innerHTML = all.length ? all.slice(0, shown).map(card).join("")
      : `<div class="card empty">${tab === "new" ? "No jobs match these filters. Try “All” under Posted, or turn on more role types." : "Nothing here yet. Jobs you save, apply to or skip show up in their own tab."}</div>`;
    $("more").hidden = all.length <= shown;
    $("csv-row").hidden = tab !== "applied" || !all.length;

    const fresh = visible.filter((j) => ageDays(j) < 1).length;
    $("s-new").textContent = fresh;
    $("hello").textContent = `${greeting()}. ${visible.filter((j) => !status[j.id]).length} jobs waiting for you.`;
    const today = appliedSince(startOfDay());
    $("s-today").textContent = today;
    $("s-week").textContent = appliedSince(startOfWeek());
    $("s-saved").textContent = Object.values(status).filter((x) => x.s === "saved").length;
    $("g-done").textContent = today;
    $("g-total").textContent = goal;
    $("g-bar").style.width = Math.min(100, (today / goal) * 100) + "%";
  }
  function goneJobs(s) {
    const ids = new Set(jobs.map((j) => j.id));
    return Object.entries(status).filter(([id, x]) => x.s === s && !ids.has(id))
      .map(([id, x]) => Object.assign({ id, gone: true, closedAt: closed[id], posted: x.at }, x.job));
  }
  // Line above the list: which roles the Role Matcher picked, how many jobs the Experience filter hides,
  // and how many saved jobs have closed
  function renderNotice() {
    const hidden = tab !== "new" ? [] : jobs.filter((j) => !j.manual && !status[j.id] && !filters.levels.includes(j.lvl) && passesFilters(j, true));
    const asks3 = hidden.length && hidden.every((j) => !FRESHER_LEVELS.includes(j.lvl));
    const shut = tab === "saved" ? goneJobs("saved").filter((j) => j.closedAt).length : 0;
    const parts = [];
    if (shut) parts.push(`${shut} saved ${shut === 1 ? "job has" : "jobs have"} closed: the company took ${shut === 1 ? "it" : "them"} down. <button type="button" class="link-btn" id="n-closed">Remove closed jobs</button>`);
    if (fromMatcher) parts.push(`Showing <b>${esc(fromMatcher.join(" + "))}</b> jobs from your Role Matcher result. <button type="button" class="link-btn" id="n-roles">Show all roles</button>`);
    if (hidden.length) parts.push(`${hidden.length} ${hidden.length === 1 ? "job" : "jobs"}${asks3 ? " asking 3+ years" : ""} ${hidden.length === 1 ? "is" : "are"} hidden by the Experience filter. <button type="button" class="link-btn" id="n-levels">Show ${hidden.length === 1 ? "it" : "them"}</button>`);
    $("notice").hidden = !parts.length;
    $("notice").innerHTML = parts.map((p) => `<p>${p}</p>`).join("");
  }
  const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };

  // ---------- Apply kit ----------
  function renderKit() {
    if (editingKit) {
      $("kit").innerHTML = `<form class="kit-edit" id="kit-form">${KIT_FIELDS.map(([k, l]) => `<label for="kit-${k}">${l}</label><input class="input" id="kit-${k}" name="${k}" value="${esc(kit[k])}">`).join("")}
        <label for="kit-intro">Short intro note</label><textarea class="input" id="kit-intro" name="intro">${esc(kit.intro)}</textarea>
        <p style="margin:12px 0 0;display:flex;gap:8px"><button class="btn" type="submit">Save</button><button class="btn-line" type="button" id="kit-cancel">Cancel</button></p></form>`;
      $("k-edit").hidden = true;
      return;
    }
    $("k-edit").hidden = false;
    const filled = KIT_FIELDS.filter(([k]) => kit[k]);
    $("kit").innerHTML = `<div class="kit">${filled.length ? filled.map(([k, l]) => `<div class="kit-item"><div><div class="label">${l}</div><div class="v">${esc(kit[k])}</div></div><button type="button" class="copy" data-copy="${k}">Copy</button></div>`).join("")
      : `<p class="small" style="margin:0">Add your name, email, LinkedIn, GitHub and portfolio with <b>Edit</b>.</p>`}</div>
      <div class="note"><div class="row"><span class="label">Short intro note</span><button type="button" class="copy" data-copy="intro" style="height:30px">Copy</button></div><p>${esc(kit.intro)}</p></div>`;
  }
  $("k-edit").addEventListener("click", () => { editingKit = true; renderKit(); });
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "kit-form") return;
    e.preventDefault();
    const fd = new FormData(e.target);
    for (const [k] of KIT_FIELDS) kit[k] = String(fd.get(k) || "").trim();
    kit.intro = String(fd.get("intro") || "").trim();
    save("da-kit", kit); editingKit = false; renderKit();
  });
  async function copyText(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
    const old = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = old), 1200);
  }

  // ---------- clicks ----------
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button, a");
    if (!b) return;
    if (b.dataset.act !== undefined && b.dataset.id) setStatus(b.dataset.id, b.dataset.act);
    else if (b.dataset.tab) { tab = b.dataset.tab; shown = PAGE; renderFilters(); render(); }
    else if (b.dataset.region) { filters.regions = toggle(filters.regions, b.dataset.region); changed(); }
    else if (b.dataset.level) { filters.levels = toggle(filters.levels, b.dataset.level); changed(); }
    else if (b.dataset.age !== undefined) { filters.age = +b.dataset.age; changed(); }
    else if (b.dataset.startups !== undefined) { filters.startups = b.dataset.startups === "1"; changed(); }
    else if (b.dataset.copy) copyText(kit[b.dataset.copy] || "", b);
    else if (b.id === "kit-cancel") { editingKit = false; renderKit(); }
    else if (b.dataset.addOpen) { addOpen = true; renderAdd(); $("add-box").scrollIntoView({ behavior: "smooth", block: "nearest" }); }
    else if (b.id === "add-cancel") { addOpen = false; renderAdd(); }
    else if (b.dataset.del) { if (confirm("Delete this job you added?")) deleteManual(b.dataset.del); }
    else if (b.id === "more") { shown += PAGE; render(); }
    else if (b.id === "f-reset") { leaveMatcher(); filters = JSON.parse(JSON.stringify(DEFAULT_FILTERS)); changed(); }
    else if (b.id === "n-roles") { leaveMatcher(); filters.roles = ROLES.slice(); changed(); }
    else if (b.id === "n-levels") { filters.levels = LEVELS.slice(); changed(); }
    else if (b.id === "n-closed") { goneJobs("saved").filter((j) => j.closedAt).forEach((j) => delete status[j.id]); save("da-status", status); render(); }
    else if (b.id === "g-edit") {
      const v = parseInt(prompt("How many applications a day is your goal?", goal), 10);
      if (v > 0 && v < 500) { goal = v; save("da-goal", goal); render(); }
    } else if (b.id === "csv") downloadCSV();
  });
  let qTimer;
  $("q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { query = e.target.value.trim().toLowerCase(); shown = PAGE; render(); }, 150); });

  function downloadCSV() {
    const rows = [["Applied on", "Title", "Company", "Location", "Link"]];
    Object.values(status).filter((x) => x.s === "applied").sort((a, b) => b.at.localeCompare(a.at))
      .forEach((x) => rows.push([x.at.slice(0, 10), x.job.t, x.job.c, x.job.place, x.job.url]));
    const csv = rows.map((r) => r.map((v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "my-applications.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- start ----------
  renderKit();
  fetch("jobs.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
    feed = d.jobs || []; closed = d.closed || {}; maxAgeDays = d.maxAgeDays || maxAgeDays;
    large = new Set((d.companies || []).filter((c) => c.large).map((c) => c.name));
    ycBatch = new Map((d.companies || []).filter((c) => c.yc).map((c) => [c.name, c.yc])); mergeJobs();
    const up = new Date(d.updated), hours = (Date.now() - up) / 36e5;
    const n = (d.companies || []).filter((c) => c.ok).length;
    $("updated").innerHTML = `<span class="dot ${hours > 36 ? "old" : ""}"></span><span>Updated ${esc(up.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))} · from ${n} companies</span>`;
    renderFilters(); render();
  }).catch(() => {
    $("updated").innerHTML = `<span class="dot old"></span><span>Couldn't load jobs.json</span>`;
    mergeJobs(); renderFilters();
    $("list").innerHTML = `<div class="card empty">No job list yet. Run <code>node scripts/fetch-jobs.mjs</code> to create <code>public/jobs.json</code>, then reload.</div>`;
  });
})();
