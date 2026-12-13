// DailyApply — Open source page.
// Loads opensource.json (written each morning by scripts/fetch-opensource.mjs) and jobs.json (to show a company's open jobs).
// Your tab and filters are kept in this browser's localStorage.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const compact = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  const LANG = { TypeScript: "#3178C6", JavaScript: "#E5C02B", Python: "#3572A5", Go: "#00ADD8", Rust: "#DEA584", Ruby: "#CC342D", Java: "#B07219",
    "C++": "#F34B7D", C: "#555555", "C#": "#178600", PHP: "#4F5D95", Kotlin: "#A97BFF", Swift: "#F05138", Dart: "#00B4AB", Elixir: "#6E4A7E", HTML: "#E34C26" };
  const ARROW = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>`;

  let data = { india: [], global: [] }, jobsBy = {};
  let tab = load("da-os-tab", "india");
  let f = Object.assign({ langs: [], gfiOnly: false, sort: "issues" }, load("da-os-filters", {}));
  let query = "", sel = null, openMobile = false;

  const ago = (iso) => {
    const d = Math.floor((Date.now() - new Date(iso)) / 864e5);
    return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? d + " days ago" : d < 365 ? Math.round(d / 30) + " months ago" : Math.round(d / 365) + " yr ago";
  };
  const stars = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n));
  const issuesLabel = (p) => `${p.gfi}${p.gfiMore ? "+" : ""} beginner ${p.gfi === 1 ? "issue" : "issues"}`;
  const jobsOf = (p) => tab === "india" ? jobsBy[compact(p.org)] : null;   // only Indian projects' companies are on the jobs list

  function shown() {
    const list = (data[tab] || []).filter((p) => (!f.langs.length || f.langs.includes(p.lang || "Other")) && (!f.gfiOnly || p.gfi > 0)
      && (!query || query.split(/\s+/).every((w) => `${p.name} ${p.org} ${p.repo} ${p.what} ${p.lang} ${(p.topics || []).join(" ")}`.toLowerCase().includes(w))));
    const by = { issues: (a, b) => b.gfi - a.gfi || b.stars - a.stars, stars: (a, b) => b.stars - a.stars, active: (a, b) => b.pushed.localeCompare(a.pushed) };
    return list.sort(by[f.sort] || by.issues);
  }

  function renderTabs() {
    $("tabs").innerHTML = [["india", "India"], ["global", "Global"]]
      .map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${l} <span>${(data[k] || []).length}</span></button>`).join("");
  }

  function renderFilters() {
    const counts = {};
    for (const p of data[tab] || []) counts[p.lang || "Other"] = (counts[p.lang || "Other"] || 0) + 1;
    const langs = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const withIssues = (data[tab] || []).filter((p) => p.gfi > 0).length;
    $("filters").innerHTML = `<h2 class="label">Language</h2><div class="chips">${langs.map(([l, n]) =>
        `<button type="button" class="chip" data-lang="${esc(l)}" aria-pressed="${f.langs.includes(l)}">${esc(l)} (${n})</button>`).join("")}</div>
      <h2 class="label">Beginners</h2>
      <label class="check"><input type="checkbox" id="gfi-only" ${f.gfiOnly ? "checked" : ""}><span>Has beginner issues</span><span class="count">${withIssues}</span></label>
      <h2 class="label">Sort</h2><div class="chips">${[["issues", "Most beginner issues"], ["stars", "Most stars"], ["active", "Recently active"]].map(([k, l]) =>
        `<button type="button" class="chip" data-sort="${k}" aria-pressed="${f.sort === k}">${l}</button>`).join("")}</div>
      <p class="small" style="margin:18px 0 0"><button type="button" class="link-btn" id="f-reset">Reset filters</button></p>
      <p class="small" style="margin:14px 0 0">${tab === "india"
        ? "A hand-picked list of active projects built by Indian companies and communities. To add one, put a line in <code>data/opensource.json</code>."
        : "The most-starred projects on GitHub that changed in the last 30 days and have more than 5 beginner issues, found by GitHub's own search."}
        Only issues with activity in the last 6 months, and nobody assigned, are counted.</p>`;
  }

  function card(p) {
    const jobs = jobsOf(p);
    return `<article class="card job repo" tabindex="0" data-repo="${esc(p.repo)}" aria-current="${p.repo === sel}">
      <div class="av" aria-hidden="true">${esc(p.name.charAt(0).toUpperCase())}</div>
      <div class="job-main">
        <h3>${esc(p.name)}</h3>${p.org !== p.name ? ` <span class="org">· ${esc(p.org)}</span>` : ""}
        <p class="what">${esc(p.what || "No description.")}</p>
        <div class="tags">
          ${p.lang ? `<span class="tag"><span class="lang-dot" style="background:${LANG[p.lang] || "#9AA1AD"}"></span>${esc(p.lang)}</span>` : ""}
          <span class="tag">★ ${stars(p.stars)}</span><span class="tag">active ${ago(p.pushed)}</span>
          ${p.gfi ? `<span class="tag gfi">${issuesLabel(p)}</span>` : ""}
          ${jobs && jobs.ok && jobs.total ? `<span class="tag role">${jobs.total} open jobs</span>` : ""}
        </div>
      </div>
    </article>`;
  }

  function side(p, inline) {
    const jobs = jobsOf(p);
    const links = [["GitHub", `https://github.com/${p.repo}`], p.home && ["Website", p.home],
      ["How to contribute", p.contributing || `https://github.com/${p.repo}/contribute`], ["Beginner issues", p.gfiUrl]].filter(Boolean);
    return `${inline ? `<button type="button" class="icon-btn close" aria-label="Close details">✕</button>` : ""}
      <h2>${esc(p.name)}</h2>
      <div class="sub">${esc(p.org)}${p.lang ? " · " + esc(p.lang) : ""} · ★ ${stars(p.stars)}${p.license ? " · " + esc(p.license) : ""}</div>
      <p class="desc">${esc(p.what || "No description.")}</p>
      ${p.topics && p.topics.length ? `<div class="tags" style="margin-top:10px">${p.topics.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}
      <h3>Links</h3>
      <div class="os-links">${links.map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${l} ${ARROW}</a>`).join("")}</div>
      <h3>${p.gfi ? `Newest beginner issues · ${p.gfi}${p.gfiMore ? "+" : ""} open` : "Beginner issues"}</h3>
      ${p.gfi ? `<ul class="issues">${p.issues.map((i) => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.t)}<small>opened ${ago(i.d)} · ${i.c} ${i.c === 1 ? "comment" : "comments"}</small></a></li>`).join("")}</ul>`
        : `<p class="small" style="margin:0">None open and unassigned right now. GitHub's <a href="https://github.com/${esc(p.repo)}/contribute" target="_blank" rel="noopener">contribute page</a> lists other ways in.</p>`}
      ${jobs && jobs.ok && jobs.total ? `<h3>Jobs at ${esc(p.org)}</h3><div class="jobs-box"><span><b>${jobs.total} open ${jobs.total === 1 ? "job" : "jobs"}</b>${jobs.matched ? ` · ${jobs.matched} match your roles` : ""}</span><a class="btn" style="height:34px" href="${esc(jobs.board)}" target="_blank" rel="noopener">View ${ARROW}</a></div>` : ""}
      <p class="how">First time? Read “How to contribute”, pick an issue nobody is assigned to, and comment to ask for it before you start.</p>`;
  }

  const mobile = () => matchMedia("(max-width: 1100px)").matches;   // same width as the CSS that hides the side column
  function render() {
    renderTabs();
    const list = shown();
    if (!list.some((p) => p.repo === sel)) { sel = list[0] ? list[0].repo : null; openMobile = false; }
    const cur = list.find((p) => p.repo === sel);
    $("list").innerHTML = list.length
      ? list.map((p) => card(p) + (mobile() && openMobile && p.repo === sel ? `<aside class="card os-side" aria-label="Project details">${side(p, true)}</aside>` : "")).join("")
      : `<div class="card empty">No projects match these filters.</div>`;
    $("side").innerHTML = cur ? side(cur, false) : "";
    $("side").hidden = !cur;
  }
  function changed() { save("da-os-filters", f); renderFilters(); render(); }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"), c = e.target.closest(".repo");
    if (b && b.dataset.tab) { tab = b.dataset.tab; save("da-os-tab", tab); f.langs = []; sel = null; changed(); }
    else if (b && b.dataset.lang) { const l = b.dataset.lang; f.langs = f.langs.includes(l) ? f.langs.filter((x) => x !== l) : f.langs.concat(l); changed(); }
    else if (b && b.dataset.sort) { f.sort = b.dataset.sort; changed(); }
    else if (b && b.id === "f-reset") { f = { langs: [], gfiOnly: false, sort: "issues" }; changed(); }
    else if (b && b.classList.contains("close")) { openMobile = false; render(); }
    else if (c && !e.target.closest("a")) {
      openMobile = !(c.dataset.repo === sel && openMobile);
      sel = c.dataset.repo; render();
      if (!mobile()) $("side").scrollIntoView({ block: "nearest" });
    }
  });
  document.addEventListener("keydown", (e) => {
    const c = e.target.closest && e.target.closest(".repo");
    if (c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); c.click(); }
  });
  document.addEventListener("change", (e) => { if (e.target.id === "gfi-only") { f.gfiOnly = e.target.checked; changed(); } });
  let qTimer;
  $("q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { query = e.target.value.trim().toLowerCase(); render(); }, 150); });

  Promise.all([
    fetch("opensource.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    fetch("jobs.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([d, jobs]) => {
    data = d;
    for (const c of (jobs && jobs.companies) || []) jobsBy[compact(c.name)] = c;
    if (!data[tab]) tab = "india";
    const up = new Date(d.updated), hours = (Date.now() - up) / 36e5;
    $("updated").innerHTML = `<span class="dot ${hours > 36 ? "old" : ""}"></span><span>Updated ${esc(up.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</span>`;
    renderFilters(); render();
  }).catch(() => {
    $("updated").innerHTML = `<span class="dot old"></span><span>Couldn't load opensource.json</span>`;
    $("filters").hidden = true; $("side").hidden = true;
    $("list").innerHTML = `<div class="card empty">Nothing collected yet. Run <code>node scripts/fetch-opensource.mjs</code> to create <code>public/opensource.json</code>, then reload.</div>`;
  });
})();
