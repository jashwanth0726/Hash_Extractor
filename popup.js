const TYPES = ["MD5", "SHA1", "SHA256"];
let current = null; // last scan result
let view = "hashes";
let query = "";
const collapsed = new Set(); // collapsed group keys: "MD5" | "SHA1" | "SHA256" | "link:<domain>"

const $ = (id) => document.getElementById(id);

// ---------- inline icons (local strings only, CSP-safe) ----------
const ICONS = {
  copy: '<svg class="icon i-base" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  check: '<svg class="icon i-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  chevron: '<svg class="icon chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  external: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>',
  github: '<svg class="icon gh-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>',
  link: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  alert: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16.5h.01"/></svg>'
};

// ---------- status pill ----------
function setStatus(msg, state = "idle") {
  const el = $("status");
  el.dataset.state = state;
  el.querySelector(".status-text").textContent = msg;
  el.title = msg;
}

// ---------- toast + copy feedback ----------
let toastTimer = null;
let toastHideTimer = null;

function showToast(msg, kind = "ok") {
  const t = $("toast");
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  t.dataset.kind = kind;
  t.querySelector(".toast-icon").innerHTML = kind === "error" ? ICONS.alert : ICONS.check;
  t.querySelector(".toast-text").textContent = msg;
  t.hidden = false;
  t.classList.remove("show");
  void t.offsetWidth; // restart the transition
  t.classList.add("show");
  toastTimer = setTimeout(() => {
    t.classList.remove("show");
    toastHideTimer = setTimeout(() => { t.hidden = true; }, 220);
  }, 2000);
}

function flash(btn) {
  if (!btn) return;
  btn.classList.add("is-done");
  clearTimeout(btn._flashTimer);
  btn._flashTimer = setTimeout(() => btn.classList.remove("is-done"), 1500);
}

function flashRow(li) {
  li.classList.add("is-copied");
  clearTimeout(li._flashTimer);
  li._flashTimer = setTimeout(() => li.classList.remove("is-copied"), 900);
}

// ---------- link helpers ----------
const stripWww = (h) => h.replace(/^www\./i, "").toLowerCase();

function isGithubHost(h) {
  return h === "github.com" || h.endsWith(".github.com") ||
         h === "githubusercontent.com" || h.endsWith(".githubusercontent.com") ||
         h === "github.io" || h.endsWith(".github.io");
}

// Keep only links that leave the scanned page's site, then group them.
// GitHub (github.com, gist, raw.githubusercontent.com, *.github.io) gets one group.
function groupLinks(links, pageHost) {
  const own = stripWww(pageHost || "");
  const groups = new Map();
  for (const href of links) {
    let u;
    try { u = new URL(href); } catch { continue; }
    const host = stripWww(u.hostname);
    if (!host || host === own) continue;
    const name = isGithubHost(host) ? "GitHub" : host;
    if (!groups.has(name)) groups.set(name, new Set());
    groups.get(name).add(u.href);
  }
  const out = [...groups.entries()].map(([name, set]) => ({ name, items: [...set].sort() }));
  out.sort((a, b) => {
    if (a.name === "GitHub") return -1;
    if (b.name === "GitHub") return 1;
    return b.items.length - a.items.length || a.name.localeCompare(b.name);
  });
  return out;
}

// ---------- scan ----------
async function scan() {
  const btn = $("scan");
  const label = btn.querySelector(".btn-label");
  btn.disabled = true;
  btn.classList.add("is-loading");
  btn.setAttribute("aria-busy", "true");
  label.textContent = "Scanning...";
  setStatus("Scanning the page for hashes and external links...", "scanning");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("No active tab found.");

    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["extractor.js"]
    });

    // Merge results from the main page and any iframes, de-duplicated.
    const merged = { MD5: new Set(), SHA1: new Set(), SHA256: new Set() };
    const allLinks = new Set();
    let url = tab.url, title = tab.title, host = "";
    for (const f of frames) {
      if (!f.result) continue;
      if (f.frameId === 0) { url = f.result.url; title = f.result.title; host = f.result.host; }
      for (const t of TYPES) f.result.groups[t].forEach(h => merged[t].add(h));
      f.result.links.forEach(l => allLinks.add(l));
    }

    const groups = {};
    let total = 0;
    for (const t of TYPES) { groups[t] = [...merged[t]].sort(); total += groups[t].length; }

    const linkGroups = groupLinks([...allLinks], host);
    const linkTotal = linkGroups.reduce((n, g) => n + g.items.length, 0);

    current = { url, title, groups, total, linkGroups, linkTotal };
    resetFilter();
    render(current);
    const scroller = document.querySelector(".content");
    if (scroller) scroller.scrollTop = 0;
  } catch (e) {
    current = null;
    resetFilter();
    $("tabs").hidden = true;
    $("filter-row").hidden = true;
    $("hashes").hidden = true;
    $("links").hidden = true;
    $("idle").hidden = false;
    setStatus("Cannot scan this page: " + (e.message || e) +
      " (Chrome blocks extensions on chrome:// pages, the Web Store and the built-in PDF viewer.)", "error");
  } finally {
    btn.disabled = false;
    btn.classList.remove("is-loading");
    btn.removeAttribute("aria-busy");
    label.textContent = "Scan page";
  }
}

// ---------- render ----------
function summaryText(res) {
  return `Found ${res.total} hash${res.total === 1 ? "" : "es"} and ` +
         `${res.linkTotal} external link${res.linkTotal === 1 ? "" : "s"} on: ${res.title || res.url}`;
}

function render(res) {
  $("idle").hidden = true;
  $("tabs").hidden = false;
  $("filter-row").hidden = false;
  $("total").textContent = res.total;
  $("link-total").textContent = res.linkTotal;

  const nothing = res.total === 0 && res.linkTotal === 0;
  setStatus(summaryText(res), nothing ? "empty" : "success");

  for (const t of TYPES) $("count-" + t).textContent = res.groups[t].length;

  // global empty states + toolbar state
  $("hash-groups").hidden = res.total === 0;
  $("hashes-empty").hidden = res.total !== 0;
  $("hashes").querySelector(".toolbar").hidden = res.total === 0;
  $("links").querySelector(".toolbar").hidden = res.linkTotal === 0;
  $("copy-all").disabled = res.total === 0;
  $("download").disabled = res.total === 0;
  $("copy-links").disabled = res.linkTotal === 0;
  $("download-links").disabled = res.linkTotal === 0;

  applyFilter();
  showView(view);
}

// ---------- filter ----------
function resetFilter() {
  query = "";
  const input = $("filter");
  if (input) input.value = "";
  const clear = $("filter-clear");
  if (clear) clear.hidden = true;
}

function applyFilter() {
  if (!current) return;
  for (const t of TYPES) fillHashList(t);
  fillLinkGroups();
}

// ---------- hashes ----------
function emptyRow(text) {
  const li = document.createElement("li");
  li.className = "empty";
  li.textContent = text;
  return li;
}

function fillHashList(t) {
  const list = $("list-" + t);
  list.textContent = "";
  const all = current.groups[t];
  const q = query.trim().toLowerCase();
  const rows = q ? all.filter(h => h.includes(q)) : all;

  if (!all.length) {
    list.appendChild(emptyRow("No " + t + " hashes on this page"));
  } else if (!rows.length) {
    list.appendChild(emptyRow("No " + t + " hashes match"));
  } else {
    for (const h of rows) {
      const li = document.createElement("li");
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      li.setAttribute("aria-label", "Copy " + t + " hash " + h);
      li.title = "Click to copy";

      const text = document.createElement("span");
      text.className = "hash-text";
      text.textContent = h;

      const ic = document.createElement("span");
      ic.className = "row-copy";
      ic.setAttribute("aria-hidden", "true");
      ic.innerHTML = ICONS.copy;

      li.append(text, ic);
      li.addEventListener("click", () => {
        copy(h, "Copied " + t + " hash");
        flashRow(li);
        flash(document.querySelector('button.copy[data-type="' + t + '"]'));
      });
      li.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); li.click(); }
      });
      list.appendChild(li);
    }
  }

  list.hidden = collapsed.has(t);
}

// ---------- links ----------
function initials(name) {
  const host = name.replace(/^www\./i, "");
  const parts = host.split(/[.\-_]+/).filter(Boolean);
  // Drop the TLD when there is a name in front of it, then take up to two initials.
  const core = (parts.length > 1 ? parts.slice(0, -1) : parts).filter(p => !/^\d+$/.test(p));
  let letters = "";
  for (const p of core) {
    letters += p[0];
    if (letters.length === 2) break;
  }
  if (letters.length < 2) {
    const first = core[0] || host.replace(/[^a-z0-9]/gi, "") || name;
    letters = first.slice(0, 2);
  }
  return letters.toUpperCase();
}

function hueOf(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

function linkEmptyState(title, msg) {
  const box = document.createElement("div");
  box.className = "empty-state compact";

  const ic = document.createElement("span");
  ic.className = "empty-icon";
  ic.setAttribute("aria-hidden", "true");
  ic.innerHTML = ICONS.link;

  const h = document.createElement("p");
  h.className = "empty-title";
  h.textContent = title;

  const p = document.createElement("p");
  p.className = "muted";
  p.textContent = msg;

  box.append(ic, h, p);
  return box;
}

function applyCollapse(key, btn, body) {
  const isCollapsed = collapsed.has(key);
  btn.setAttribute("aria-expanded", String(!isCollapsed));
  body.hidden = isCollapsed;
  const card = btn.closest(".group");
  if (card) card.classList.toggle("is-collapsed", isCollapsed);
}

function buildLinkGroup(g, items, idx) {
  const isGh = g.name === "GitHub";
  const key = "link:" + g.name;
  const listId = "link-list-" + idx;
  const isCollapsed = collapsed.has(key);

  const wrap = document.createElement("article");
  wrap.className = "group link-group" + (isGh ? " github" : "");
  wrap.dataset.domain = g.name;

  const head = document.createElement("div");
  head.className = "group-head";

  const h3 = document.createElement("h3");
  h3.className = "group-title";

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "group-toggle";
  toggle.setAttribute("aria-controls", listId);
  toggle.setAttribute("aria-expanded", String(!isCollapsed));

  const avatar = document.createElement("span");
  avatar.className = "avatar" + (isGh ? " gh" : "");
  avatar.setAttribute("aria-hidden", "true");
  if (isGh) {
    avatar.innerHTML = ICONS.github;
  } else {
    avatar.textContent = initials(g.name);
    avatar.style.setProperty("--h", String(hueOf(g.name)));
  }

  const domain = document.createElement("span");
  domain.className = "domain-name";
  domain.textContent = g.name;
  domain.title = g.name;

  const cnt = document.createElement("span");
  cnt.className = "count";
  cnt.textContent = g.items.length;

  toggle.innerHTML = ICONS.chevron;
  toggle.append(avatar, domain, cnt);
  h3.appendChild(toggle);

  const cp = document.createElement("button");
  cp.type = "button";
  cp.className = "icon-btn copy-link";
  cp.setAttribute("aria-label", "Copy links from " + g.name);
  cp.title = "Copy links from " + g.name;
  cp.innerHTML = ICONS.copy + ICONS.check;

  head.append(h3, cp);

  const ul = document.createElement("ul");
  ul.id = listId;
  ul.className = "link-list";

  for (const href of items) {
    const li = document.createElement("li");
    li.className = "link-item";

    const a = document.createElement("a");
    a.href = href;
    a.title = "Open in a new tab";
    a.rel = "noopener noreferrer";

    const url = document.createElement("span");
    url.className = "link-url";
    url.textContent = href;
    url.title = href;

    const ext = document.createElement("span");
    ext.className = "ext-wrap";
    ext.setAttribute("aria-hidden", "true");
    ext.innerHTML = ICONS.external;

    a.append(url, ext);
    a.addEventListener("click", (ev) => {
      ev.preventDefault();
      chrome.tabs.create({ url: href });
    });
    li.appendChild(a);
    ul.appendChild(li);
  }

  wrap.append(head, ul);

  if (isCollapsed) {
    ul.hidden = true;
    wrap.classList.add("is-collapsed");
  }

  toggle.addEventListener("click", () => {
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    applyCollapse(key, toggle, ul);
  });
  cp.addEventListener("click", () => copy(g.items.join("\n"), "Copied " + g.name + " links", cp));

  return wrap;
}

function fillLinkGroups() {
  const root = $("link-groups");
  root.textContent = "";

  if (!current.linkGroups.length) {
    root.appendChild(linkEmptyState("No external links", "No external links found on this page."));
    return;
  }

  const q = query.trim().toLowerCase();
  let shown = 0;

  current.linkGroups.forEach((g, idx) => {
    const items = q
      ? g.items.filter(u => u.toLowerCase().includes(q) || g.name.toLowerCase().includes(q))
      : g.items;
    if (!items.length) return;
    shown++;
    root.appendChild(buildLinkGroup(g, items, idx));
  });

  if (!shown) {
    root.appendChild(linkEmptyState("No matches", "No external links match your filter."));
  }
}

// ---------- tabs ----------
function showView(v) {
  view = v;
  $("tabs").dataset.view = v;
  document.querySelectorAll(".tab").forEach(t => {
    const on = t.dataset.view === v;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
  });
  const scanned = !!current;
  $("hashes").hidden = !(scanned && v === "hashes");
  $("links").hidden = !(scanned && v === "links");
  const input = $("filter");
  input.placeholder = v === "hashes" ? "Filter hashes..." : "Filter domains or links...";
}

// ---------- clipboard / download ----------
async function copy(text, msg, btn) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(msg);
    flash(btn);
  } catch {
    showToast("Copy failed.", "error");
  }
}

function download(name, text) {
  const blob = new Blob([text], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function typeText(t) { return current.groups[t].join("\n"); }

// Same layout as results_hashes.txt from the Python script ("# TYPE" headings).
function allText() {
  return TYPES.filter(t => current.groups[t].length)
    .map(t => `# ${t}\n${typeText(t)}\n`)
    .join("\n");
}

function linksText() {
  return current.linkGroups.map(g => `# ${g.name}\n${g.items.join("\n")}\n`).join("\n");
}

// ---------- events ----------
$("scan").addEventListener("click", scan);

document.querySelectorAll(".tab").forEach(t =>
  t.addEventListener("click", () => showView(t.dataset.view)));

$("tabs").addEventListener("keydown", (ev) => {
  const tabs = [...document.querySelectorAll(".tab")];
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  let next = null;
  if (ev.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
  else if (ev.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
  else if (ev.key === "Home") next = tabs[0];
  else if (ev.key === "End") next = tabs[tabs.length - 1];
  if (!next) return;
  ev.preventDefault();
  next.focus();
  showView(next.dataset.view);
});

$("filter").addEventListener("input", (ev) => {
  query = ev.target.value || "";
  $("filter-clear").hidden = !query;
  applyFilter();
});
$("filter").addEventListener("search", (ev) => {
  query = ev.target.value || "";
  $("filter-clear").hidden = !query;
  applyFilter();
});
$("filter-clear").addEventListener("click", () => {
  resetFilter();
  applyFilter();
  $("filter").focus();
});

document.querySelectorAll(".group-toggle[data-collapse]").forEach(btn => {
  const key = btn.dataset.collapse;
  const body = $(btn.getAttribute("aria-controls"));
  if (!body) return;
  btn.addEventListener("click", () => {
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    applyCollapse(key, btn, body);
  });
});

$("copy-all").addEventListener("click", () => {
  if (current && current.total) copy(allText(), "Copied all hashes", $("copy-all"));
});
$("download").addEventListener("click", () => {
  if (current && current.total) {
    download("hashes.txt", allText());
    showToast("Downloaded hashes.txt");
    flash($("download"));
  }
});

document.querySelectorAll("button.copy").forEach(b =>
  b.addEventListener("click", () => {
    const t = b.dataset.type;
    if (current && current.groups[t].length) copy(typeText(t), `Copied ${t} hashes`, b);
  })
);

$("copy-links").addEventListener("click", () => {
  if (current && current.linkTotal) copy(linksText(), "Copied all links", $("copy-links"));
});
$("download-links").addEventListener("click", () => {
  if (current && current.linkTotal) {
    download("external_links.txt", linksText());
    showToast("Downloaded external_links.txt");
    flash($("download-links"));
  }
});
