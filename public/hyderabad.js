// DailyApply — Hyderabad & Andhra Pradesh page.
// Loads local.json (written each morning by scripts/fetch-local.mjs) and jobs.json (for each startup's open jobs).
// Your tab, filters and hidden walk-ins are kept in this browser's localStorage.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  const KINDS = [["IT", "IT"], ["Non-IT", "Non-IT (voice, back office…)"], ["Job mela", "Job melas"]];
  const AREAS = [["hyd", "Hyderabad"], ["tg", "Rest of Telangana"], ["ap", "Andhra Pradesh"]];
  const ROUNDS = [["seed", "Pre-seed, seed, angel", ["Pre-seed", "Seed", "Angel"]], ["a", "Pre-Series A, Series A", ["Pre-Series A", "Series A"]],
    ["later", "Later rounds", ["Series B", "Series C+", "Bridge", "Debt"]], ["none", "Round not stated", ["Not stated"]]];
  const DEFAULTS = { kinds: KINDS.map((k) => k[0]), areas: AREAS.map((a) => a[0]), rounds: ROUNDS.map((r) => r[0]), boardOnly: false };
  const BOARD_URL = { greenhouse: (s) => `https://job-boards.greenhouse.io/${s}`, lever: (s) => `https://jobs.lever.co/${s}`, ashby: (s) => `https://jobs.ashbyhq.com/${s}`,
    workable: (s) => `https://apply.workable.com/${s}/`, recruitee: (s) => `https://${s}.recruitee.com/`, keka: (s) => `https://${s}.keka.com/careers/`, jazzhr: (s) => `https://${s}.applytojob.com/apply` };

  let data = { walkins: [], startups: [] }, boards = {};
  let tab = load("da-local-tab", "walkins");
  let f = Object.assign({}, DEFAULTS, load("da-local-filters", {}));
  let hidden = load("da-local-hidden", {});        // { walkinId: ISO date you hid it }
  let showHidden = false, query = "";

  // ---------- dates ----------
  const pad = (n) => String(n).padStart(2, "0");
  const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = localDay();
  const dayName = (ymd) => new Date(ymd + "T00:00:00").toLocaleDateString([], { day: "numeric", month: "short" });
  function ago(iso) {
    const h = (Date.now() - new Date(iso)) / 36e5;
    if (h < 1) return "just now";
    if (h < 24) return Math.round(h) + "h ago";
    const d = Math.round(h / 24);
    return d === 1 ? "yesterday" : d < 30 ? d + " days ago" : Math.round(d / 30) + " mo ago";
  }
  function when(w) {
    if (!w.from) return ["", "Date not given · check the post"];
    if (w.from === w.to) return w.from === today ? ["today", "Today"] : w.from < today ? ["", "Was on " + dayName(w.from)] : ["soon", "On " + dayName(w.from)];
    if (w.from <= today && w.to >= today) return ["today", `On now · until ${dayName(w.to)}`];
    if (w.from > today) return ["soon", `${dayName(w.from)} – ${dayName(w.to)}`];
    return ["", "Ended " + dayName(w.to)];
  }
  const areaOf = (x) => (x.state === "AP" ? "ap" : x.place === "Hyderabad" ? "hyd" : "tg");
  const matchesQuery = (hay) => !query || query.split(/\s+/).every((w) => hay.toLowerCase().includes(w));

  // ---------- lists ----------
  const walkinsShown = () => data.walkins.filter((w) => (!w.to || w.to >= today) && f.kinds.includes(w.kind) && f.areas.includes(areaOf(w))
    && matchesQuery(`${w.title} ${w.company} ${w.place} ${w.kind}`));
  const roundGroup = (r) => (ROUNDS.find(([, , list]) => list.includes(r)) || ROUNDS[3])[0];
  const startupsShown = () => data.startups.filter((s) => f.rounds.includes(roundGroup(s.round)) && f.areas.includes(areaOf(s))
    && (!f.boardOnly || s.board) && matchesQuery(`${s.name} ${s.place} ${s.round} ${s.news.map((n) => n.title).join(" ")}`));

  function renderTabs() {
    const nW = walkinsShown().filter((w) => !hidden[w.id]).length, nS = startupsShown().length;
    $("tabs").innerHTML = [["walkins", "Walk-in drives", nW], ["startups", "Funded startups", nS]]
      .map(([k, l, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${l} <span>${n}</span></button>`).join("");
  }

  function renderFilters() {
    const chips = (key, list) => list.map(([v, l]) => `<button type="button" class="chip" data-f="${key}" data-v="${v}" aria-pressed="${f[key].includes(v)}">${esc(l)}</button>`).join("");
    const countArea = (list, a) => list.filter((x) => areaOf(x) === a).length;
    const src = tab === "walkins" ? data.walkins : data.startups;
    $("filters").innerHTML = (tab === "walkins"
      ? `<h2 class="label">Type</h2><div class="chips">${chips("kinds", KINDS)}</div>`
      : `<h2 class="label">Funding round</h2><div class="chips">${chips("rounds", ROUNDS)}</div>
         <h2 class="label">Jobs</h2><label class="check"><input type="checkbox" id="board-only" aria-label="Only startups with a job board" ${f.boardOnly ? "checked" : ""}><span>Only startups with a job board</span><span class="count">${data.startups.filter((s) => s.board).length}</span></label>`)
      + `<h2 class="label">Where</h2><div class="chips">${chips("areas", AREAS.map(([v, l]) => [v, `${l} (${countArea(src, v)})`]))}</div>`
      + `<p class="small" style="margin:18px 0 0"><button type="button" class="link-btn" id="f-reset">Reset filters</button></p>`
      + (tab === "walkins"
        ? `<p class="small" style="margin:14px 0 0">A drive stays here until its last day. When a post gives no date, it stays ${data.undatedWalkinDays || 7} days.</p>`
        : `<p class="small" style="margin:14px 0 0">Startups stay here ${data.startupKeepDays || 180} days after the news. When one has a public job board, its jobs are also added to <a href="index.html">Today's jobs</a>.</p>`);
  }

  function walkinCard(w) {
    const [cls, label] = when(w);
    const fresh = Date.now() - new Date(w.posted) < 864e5;
    const also = w.also && w.also.length ? `<span class="tag">also on ${w.also.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.src)}</a>`).join(", ")}</span>` : "";
    return `<article class="card job${hidden[w.id] ? " is-hidden" : ""}">
      <div class="av" aria-hidden="true">${esc((w.company || w.title).charAt(0).toUpperCase())}</div>
      <div class="job-main">
        <h3>${esc(w.title)}</h3>${fresh ? `<span class="new">NEW</span>` : ""}
        <div class="sub">${w.company ? esc(w.company) + " · " : ""}${esc(w.place)}</div>
        <div class="tags"><span class="tag role">${esc(w.kind)}</span><span class="tag ${cls}">${esc(label)}</span><span class="tag">posted ${ago(w.posted)} · via ${esc(w.src)}</span>${also}</div>
      </div>
      <div class="acts">
        <button type="button" class="icon-btn" data-hide="${w.id}" aria-label="${hidden[w.id] ? "Show" : "Hide"} ${esc(w.title)}" title="${hidden[w.id] ? "Show again" : "Hide"}">${hidden[w.id]
          ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A505C" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7z"/><circle cx="12" cy="12" r="3"/></svg>`
          : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A505C" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`}</button>
        <a class="btn" href="${esc(w.url)}" target="_blank" rel="noopener">Details <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></a>
      </div>
    </article>`;
  }

  function startupCard(s) {
    const fresh = Date.now() - new Date(s.announced) < 3 * 864e5;
    const row = s.board && boards[`${s.board.ats}:${s.board.slug}`.toLowerCase()];
    const boardUrl = s.board && ((row && row.board) || (BOARD_URL[s.board.ats] && BOARD_URL[s.board.ats](s.board.slug)));
    const jobs = s.board
      ? `<a class="btn" href="${esc(boardUrl)}" target="_blank" rel="noopener">${row && row.ok ? `${row.total} open ${row.total === 1 ? "job" : "jobs"}` : "Job board"} <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></a>`
      : `<a class="btn-line" style="display:inline-flex;align-items:center;text-decoration:none;color:inherit" href="https://www.google.com/search?q=${encodeURIComponent(`"${s.name}" careers OR jobs`)}" target="_blank" rel="noopener">Find careers page ↗</a>`;
    const matchTag = row && row.matched ? `<span class="tag role">${row.matched} match your roles · in <a href="index.html">Today's jobs</a></span>` : "";
    const sources = [...new Set(s.news.map((n) => n.src))];
    return `<article class="card job">
      <div class="av" aria-hidden="true">${esc(s.name.charAt(0).toUpperCase())}</div>
      <div class="job-main">
        <h3>${esc(s.name)}</h3>${fresh ? `<span class="new">NEW</span>` : ""}
        <div class="sub">${s.amount ? "Raised " + esc(s.amount) + " · " : "Raised funding · "}${esc(s.place)}</div>
        <div class="tags"><span class="tag ${s.round === "Not stated" ? "" : "role"}">${esc(s.round === "Not stated" ? "Round not stated" : s.round)}</span>${matchTag}
          <span class="tag">news ${ago(s.announced)} · ${esc(sources.slice(0, 2).join(", "))}${sources.length > 2 ? ` +${sources.length - 2}` : ""}</span></div>
      </div>
      <div class="acts">
        <a class="btn-line" style="display:inline-flex;align-items:center;text-decoration:none;color:inherit" href="${esc(s.news[0].url)}" target="_blank" rel="noopener" title="${esc(s.news[0].title)}">News ↗</a>
        ${jobs}
      </div>
    </article>`;
  }

  function render() {
    renderTabs();
    let items, notice = [];
    if (tab === "walkins") {
      const all = walkinsShown(), hiddenN = all.filter((w) => hidden[w.id]).length;
      items = (showHidden ? all : all.filter((w) => !hidden[w.id])).map(walkinCard);
      notice.push(`<b>Check before you travel.</b> These come from job blogs and news, not from the companies. Confirm the date and venue with the company. A real walk-in never asks you to pay.`);
      if (hiddenN) notice.push(`${hiddenN} hidden. <button type="button" class="link-btn" id="n-hidden">${showHidden ? "Hide them again" : "Show them"}</button>`);
    } else {
      items = startupsShown().map(startupCard);
      notice.push(`Startups in Telangana and Andhra Pradesh that raised money recently, from news headlines. Money just raised usually means hiring soon, even when no job is posted yet.`);
    }
    $("notice").innerHTML = notice.map((p) => `<p>${p}</p>`).join("");
    $("list").innerHTML = items.length ? items.join("")
      : `<div class="card empty">${tab === "walkins" ? "No walk-in drives match these filters right now. New ones arrive every morning." : "No funded startups match these filters."}</div>`;
    const rep = (data.sources && data.sources[tab]) || [];
    $("sources").innerHTML = rep.length ? "Read today from: " + rep.map((r) => r.ok ? esc(r.name) : `<span style="color:#C2410C">${esc(r.name)} (couldn't read)</span>`).join(" · ") : "";
  }

  function changed() { save("da-local-filters", f); renderFilters(); render(); }
  const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : arr.concat(v));

  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.tab) { tab = b.dataset.tab; save("da-local-tab", tab); renderFilters(); render(); }
    else if (b.dataset.f) { f[b.dataset.f] = toggle(f[b.dataset.f], b.dataset.v); changed(); }
    else if (b.dataset.hide) { const id = b.dataset.hide; if (hidden[id]) delete hidden[id]; else hidden[id] = new Date().toISOString(); save("da-local-hidden", hidden); render(); }
    else if (b.id === "n-hidden") { showHidden = !showHidden; render(); }
    else if (b.id === "f-reset") { f = JSON.parse(JSON.stringify(DEFAULTS)); changed(); }
  });
  document.addEventListener("change", (e) => { if (e.target.id === "board-only") { f.boardOnly = e.target.checked; changed(); } });
  let qTimer;
  $("q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { query = e.target.value.trim().toLowerCase(); render(); }, 150); });

  // ---------- start ----------
  Promise.all([
    fetch("local.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    fetch("jobs.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([d, jobs]) => {
    data = d;
    for (const c of (jobs && jobs.companies) || []) boards[`${c.ats}:${c.slug}`.toLowerCase()] = c;
    // forget hidden walk-ins that have left the list
    const ids = new Set(data.walkins.map((w) => w.id));
    for (const id of Object.keys(hidden)) if (!ids.has(id)) delete hidden[id];
    save("da-local-hidden", hidden);
    const up = new Date(d.updated), hours = (Date.now() - up) / 36e5;
    $("updated").innerHTML = `<span class="dot ${hours > 36 ? "old" : ""}"></span><span>Updated ${esc(up.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</span>`;
    renderFilters(); render();
  }).catch(() => {
    $("updated").innerHTML = `<span class="dot old"></span><span>Couldn't load local.json</span>`;
    $("notice").hidden = true;
    $("list").innerHTML = `<div class="card empty">Nothing collected yet. Run <code>node scripts/fetch-local.mjs</code> to create <code>public/local.json</code>, then reload.</div>`;
  });
})();
