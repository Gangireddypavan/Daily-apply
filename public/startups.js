// DailyApply — Startups page: "YC startups" (hiring now) and "Recently funded" (India and worldwide) tabs.
// Loads startups.json (written each morning by scripts/fetch-startups.mjs). Your tab and filters are kept in this browser's localStorage.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const ARROW = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>`;
  const PAGE = 40;
  const google = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

  // ---------- YC filters ----------
  const WHERE = [["india", "India"], ["remote", "Fully remote"], ["partly", "Partly remote"], ["us", "USA"], ["europe", "Europe & UK"]];
  const SIZES = [["s", "1–10 people", (t) => t && t <= 10], ["m", "11–50 people", (t) => t > 10 && t <= 50], ["l", "51+ people", (t) => t > 50]];
  const year = new Date().getFullYear();
  const BATCHES = [["new", `${year - 1}–${year}`, (k) => k >= (year - 1) * 10], ["mid", `${year - 5}–${year - 2}`, (k) => k >= (year - 5) * 10 && k < (year - 1) * 10], ["old", `Before ${year - 5}`, (k) => k < (year - 5) * 10]];
  // ---------- Funded filters ----------
  const REGIONS = [["india", "India"], ["world", "Worldwide"]];
  const ROUNDS = [["early", "Pre-seed, seed, angel", ["Pre-seed", "Seed", "Angel"]], ["a", "Pre-Series A, Series A", ["Pre-Series A", "Series A"]],
    ["b", "Series B", ["Series B", "Bridge"]], ["none", "Round not stated", ["Not stated"]]];
  const DEFAULTS = { where: [], sizes: [], batches: [], industries: [], sort: "new", regions: [], rounds: [] };

  let data = { yc: { companies: [] }, funded: { companies: [] } };
  let tab = load("da-startups-tab", "yc");
  let f = Object.assign({}, DEFAULTS, load("da-startups-filters", {}));
  let query = "", sel = null, openInline = false, limit = PAGE;

  const inline = () => matchMedia("(max-width: 1100px)").matches;   // same width as the CSS that hides the side column
  const ago = (iso) => { const d = Math.floor((Date.now() - new Date(iso)) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? d + " days ago" : Math.round(d / 30) + " mo ago"; };
  const people = (t) => (t ? `${t} ${t === 1 ? "person" : "people"}` : "Team size not given");
  const place = (loc) => String(loc || "").split(";")[0].replace(/,\s*[A-Z]{2}(?=,)/, "").trim() || "Location not given";
  const ycJobs = (slug) => `https://www.ycombinator.com/companies/${encodeURIComponent(slug)}/jobs`;
  const roundGroup = (r) => (ROUNDS.find(([, , list]) => list.includes(r)) || ROUNDS[3])[0];
  const words = (hay) => !query || query.split(/\s+/).every((w) => hay.toLowerCase().includes(w));
  const keyOf = (c) => (tab === "yc" ? c.slug : c.id);

  // ---------- lists ----------
  function shown() {
    if (tab === "funded") {
      return data.funded.companies.filter((c) => (!f.regions.length || f.regions.includes(c.india ? "india" : "world"))
        && (!f.rounds.length || f.rounds.includes(roundGroup(c.round)))
        && words(`${c.name} ${c.round} ${c.amount} ${c.news.map((n) => n.title).join(" ")}`))
        .sort((a, b) => b.announced.localeCompare(a.announced));
    }
    const list = data.yc.companies.filter((c) =>
      (!f.where.length || f.where.some((w) => c.where.includes(w)))
      && (!f.sizes.length || SIZES.some(([k, , ok]) => f.sizes.includes(k) && ok(c.team)))
      && (!f.batches.length || BATCHES.some(([k, , ok]) => f.batches.includes(k) && ok(c.bk)))
      && (!f.industries.length || f.industries.includes(c.industry))
      && words(`${c.name} ${c.one} ${c.about} ${c.sub} ${c.tags.join(" ")} ${c.loc}`));
    const by = { new: (a, b) => b.bk - a.bk || (a.team || 999) - (b.team || 999), small: (a, b) => (a.team || 1e6) - (b.team || 1e6) || b.bk - a.bk };
    return list.sort(by[f.sort] || by.new);
  }

  function renderTabs() {
    $("tabs").innerHTML = [["yc", "YC startups", data.yc.companies.length], ["funded", "Recently funded", data.funded.companies.length]]
      .map(([k, l, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${l} <span>${n}</span></button>`).join("");
  }

  const chips = (key, list, count) => list.map(([v, l]) => `<button type="button" class="chip" data-f="${key}" data-v="${esc(v)}" aria-pressed="${f[key].includes(v)}">${esc(l)}${count ? ` (${count(v)})` : ""}</button>`).join("");
  function renderFilters() {
    const reset = `<p class="small" style="margin:18px 0 0"><button type="button" class="link-btn" id="f-reset">Reset filters</button></p>`;
    if (tab === "funded") {
      const all = data.funded.companies;
      $("filters").innerHTML = `<h2 class="label">Where</h2><div class="chips">${chips("regions", REGIONS, (v) => all.filter((c) => (c.india ? "india" : "world") === v).length)}</div>
        <h2 class="label">Funding round</h2><div class="chips">${chips("rounds", ROUNDS, (v) => all.filter((c) => roundGroup(c.round) === v).length)}</div>
        ${reset}
        <p class="small" style="margin:14px 0 0">Startups that announced a pre-seed to Series B round (under $100M) in the last ${data.funded.keepDays || 90} days, read from funding headlines. Money just raised usually means hiring soon, even before jobs are posted.</p>`;
      return;
    }
    const all = data.yc.companies;
    const inds = Object.entries(all.reduce((m, c) => ((m[c.industry] = (m[c.industry] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).filter(([k]) => k !== "Unspecified");
    $("filters").innerHTML = `<h2 class="label">Where</h2><div class="chips">${chips("where", WHERE, (v) => all.filter((c) => c.where.includes(v)).length)}</div>
      <h2 class="label">Team size</h2><div class="chips">${chips("sizes", SIZES, (v) => all.filter((c) => SIZES.find((s) => s[0] === v)[2](c.team)).length)}</div>
      <h2 class="label">YC batch</h2><div class="chips">${chips("batches", BATCHES, (v) => all.filter((c) => BATCHES.find((b) => b[0] === v)[2](c.bk)).length)}</div>
      <h2 class="label">Industry</h2><div class="chips">${chips("industries", inds.map(([k]) => [k, k]), (v) => all.filter((c) => c.industry === v).length)}</div>
      <h2 class="label">Sort</h2><div class="chips">${[["new", "Newest batch"], ["small", "Smallest team"]].map(([k, l]) =>
        `<button type="button" class="chip" data-sort="${k}" aria-pressed="${f.sort === k}">${l}</button>`).join("")}</div>
      ${reset}
      <p class="small" style="margin:14px 0 0">Every Y Combinator company that says it's hiring, from a public copy of YC's directory. Pick none in a group to see all.</p>`;
  }

  // ---------- YC cards ----------
  function logo(c) {
    return c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
  }
  function ycCard(c) {
    const isNew = c.seen && Date.now() - new Date(c.seen) < 3 * 864e5;
    return `<article class="card job repo" tabindex="0" data-key="${esc(c.slug)}" aria-current="${c.slug === sel}">
      <div class="av logo-av" aria-hidden="true" data-letter="${esc(c.name.charAt(0).toUpperCase())}">${logo(c)}</div>
      <div class="job-main">
        <h3>${esc(c.name)}</h3>${isNew ? `<span class="new">NEW</span>` : ""}
        <p class="what">${esc(c.one || c.about || "")}</p>
        <div class="tags">
          <span class="tag role">YC ${esc(c.batch)}</span><span class="tag">${people(c.team)}</span><span class="tag">${esc(place(c.loc))}</span>
          ${c.where.includes("remote") ? `<span class="tag today">Fully remote</span>` : c.where.includes("partly") ? `<span class="tag">Partly remote</span>` : ""}
        </div>
      </div>
    </article>`;
  }
  function ycSide(c) {
    return `<h2>${esc(c.name)}</h2>
      <div class="sub">YC ${esc(c.batch)} · ${people(c.team)} · ${esc(c.industry)}${c.sub && c.sub !== c.industry ? " · " + esc(c.sub) : ""}</div>
      <p class="desc">${esc(c.about || c.one)}</p>
      ${c.tags.length ? `<div class="tags" style="margin-top:10px">${c.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}
      <h3>Where</h3><p class="small" style="margin:0;color:var(--ink2)">${esc(c.loc || "Not given")}${c.where.includes("remote") ? " · fully remote" : c.where.includes("partly") ? " · partly remote" : ""}</p>
      <h3>Links</h3>
      <div class="os-links">
        <a href="${esc(ycJobs(c.slug))}" target="_blank" rel="noopener">Open jobs ${ARROW}</a>
        ${c.web ? `<a href="${esc(c.web)}" target="_blank" rel="noopener">Website ${ARROW}</a>` : ""}
        <a href="https://www.ycombinator.com/companies/${encodeURIComponent(c.slug)}" target="_blank" rel="noopener">YC profile ${ARROW}</a>
        <a href="${google(`"${c.name}" careers`)}" target="_blank" rel="noopener">Careers page ${ARROW}</a>
      </div>
      <p class="how">Small teams read every application. Apply on the jobs page (YC's free Work at a Startup account) or the company's site, and say in one line why this company.</p>`;
  }

  // ---------- Funded cards ----------
  function fundedCard(c) {
    const fresh = Date.now() - new Date(c.announced) < 3 * 864e5;
    const srcs = [...new Set(c.news.map((n) => n.src))];
    return `<article class="card job repo" tabindex="0" data-key="${esc(c.id)}" aria-current="${c.id === sel}">
      <div class="av" aria-hidden="true">${esc(c.name.charAt(0).toUpperCase())}</div>
      <div class="job-main">
        <h3>${esc(c.name)}</h3>${fresh ? `<span class="new">NEW</span>` : ""}
        <p class="what">${c.amount ? "Raised " + esc(c.amount) : "Raised funding"}${c.round !== "Not stated" ? " · " + esc(c.round) : ""}</p>
        <div class="tags">
          <span class="tag ${c.india ? "role" : ""}">${c.india ? "India" : "Worldwide"}</span>
          ${c.yc ? `<span class="tag today">YC ${esc(c.yc.batch)}</span>` : ""}
          <span class="tag">news ${ago(c.announced)} · ${esc(srcs[0])}${srcs.length > 1 ? ` +${srcs.length - 1}` : ""}</span>
        </div>
      </div>
    </article>`;
  }
  function fundedSide(c) {
    return `<h2>${esc(c.name)}</h2>
      <div class="sub">${c.amount ? "Raised " + esc(c.amount) : "Raised funding"} · ${esc(c.round === "Not stated" ? "round not stated" : c.round)} · ${c.india ? "India" : "Worldwide"}</div>
      <h3>In the news</h3>
      <ul class="issues">${c.news.slice().reverse().slice(0, 4).map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}<small>${esc(n.src)} · ${ago(n.at)}</small></a></li>`).join("")}</ul>
      <h3>Find them</h3>
      <div class="os-links">
        ${c.yc ? `<a href="${esc(ycJobs(c.yc.slug))}" target="_blank" rel="noopener">YC jobs ${ARROW}</a>` : ""}
        <a href="${google(`"${c.name}" careers OR jobs`)}" target="_blank" rel="noopener">Careers page ${ARROW}</a>
        <a href="${google(`"${c.name}" startup official site`)}" target="_blank" rel="noopener">Website ${ARROW}</a>
        <a href="${google(`site:linkedin.com/company "${c.name}"`)}" target="_blank" rel="noopener">LinkedIn ${ARROW}</a>
      </div>
      <p class="how">Just-funded teams hire before they post jobs. A short note to a founder (what you'd build for them, one link to your work) often works better than waiting for a listing.</p>`;
  }

  // ---------- render ----------
  function render() {
    renderTabs();
    const list = shown();
    if (!list.some((c) => keyOf(c) === sel)) { sel = list[0] ? keyOf(list[0]) : null; openInline = false; }
    const cur = list.find((c) => keyOf(c) === sel);
    const card = tab === "yc" ? ycCard : fundedCard, side = tab === "yc" ? ycSide : fundedSide;
    const close = `<button type="button" class="icon-btn close" aria-label="Close details">✕</button>`;
    $("list").innerHTML = list.length
      ? list.slice(0, limit).map((c) => card(c) + (inline() && openInline && keyOf(c) === sel ? `<aside class="card os-side" aria-label="Details">${close}${side(c)}</aside>` : "")).join("")
      : `<div class="card empty">No startups match these filters.</div>`;
    $("more").hidden = list.length <= limit;
    $("more").textContent = `Show more (${list.length - limit} left)`;
    $("side").innerHTML = cur ? side(cur) : "";
    $("side").hidden = !cur;
    const remoteNote = tab === "yc" && f.where.some((w) => w === "remote" || w === "partly");
    const src = tab === "funded" && data.funded.sources ? data.funded.sources.filter((s) => !s.ok).map((s) => s.name) : [];
    $("notice").innerHTML = `<p><b>${list.length}</b> ${list.length === 1 ? "startup" : "startups"} ${tab === "yc" ? "hiring" : "funded recently"}${remoteNote ? ". Remote often means remote within the US or Europe: check each job's location before you apply" : ""}${src.length ? `. Couldn't read today: ${esc(src.join(", "))}` : ""}.</p>`;
  }
  function changed() { save("da-startups-filters", f); limit = PAGE; renderFilters(); render(); }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"), c = e.target.closest(".repo");
    if (b && b.dataset.tab) { tab = b.dataset.tab; save("da-startups-tab", tab); sel = null; changed(); }
    else if (b && b.dataset.f) { const k = b.dataset.f, v = b.dataset.v; f[k] = f[k].includes(v) ? f[k].filter((x) => x !== v) : f[k].concat(v); changed(); }
    else if (b && b.dataset.sort) { f.sort = b.dataset.sort; changed(); }
    else if (b && b.id === "f-reset") { f = JSON.parse(JSON.stringify(DEFAULTS)); changed(); }
    else if (b && b.id === "more") { limit += PAGE; render(); }
    else if (b && b.classList.contains("close")) { openInline = false; render(); }
    else if (c && !e.target.closest("a")) {
      openInline = !(c.dataset.key === sel && openInline);
      sel = c.dataset.key; render();
      if (!inline()) $("side").scrollIntoView({ block: "nearest" });
    }
  });
  document.addEventListener("keydown", (e) => {
    const c = e.target.closest && e.target.closest(".repo");
    if (c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); c.click(); }
  });
  let qTimer;
  $("q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { query = e.target.value.trim().toLowerCase(); limit = PAGE; render(); }, 150); });

  fetch("startups.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
    data = { yc: d.yc || { companies: [] }, funded: d.funded || { companies: [] }, updated: d.updated };
    if (tab !== "yc" && tab !== "funded") tab = "yc";
    const up = new Date(d.updated), hours = (Date.now() - up) / 36e5;
    $("updated").innerHTML = `<span class="dot ${hours > 36 ? "old" : ""}"></span><span>Updated ${esc(up.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</span>`;
    renderFilters(); render();
  }).catch(() => {
    $("updated").innerHTML = `<span class="dot old"></span><span>Couldn't load startups.json</span>`;
    $("filters").hidden = true; $("side").hidden = true; $("notice").hidden = true;
    $("list").innerHTML = `<div class="card empty">Nothing collected yet. Run <code>node scripts/fetch-startups.mjs</code> to create <code>public/startups.json</code>, then reload.</div>`;
  });
})();
